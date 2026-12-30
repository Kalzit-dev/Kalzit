//! The web UI, embedded into the binary at build time from `ui/dist`.
//!
//! The UI's build leaves its text files in gzip only (`ui/scripts/pack.mjs`), and they go out that
//! way: nothing is packed while the server answers. A client that takes no gzip gets the file
//! unpacked, and that form is kept for the next one (`Unpacked`). This is for these files alone:
//! they are the same for everybody and hold no secret.
//! Answers of the API are never packed (docs/quality/performance/compressing-answers.md).

use std::borrow::Cow;
use std::collections::BTreeMap;
use std::io::Read as _;
use std::sync::Mutex;

use axum::body::Bytes;
use axum::extract::State;
use axum::http::{HeaderMap, HeaderValue, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};

use crate::app::AppState;
use crate::locks::MutexExt as _;

#[derive(rust_embed::Embed)]
#[folder = "../ui/dist"]
// A server built before the UI still starts and says what is missing.
#[allow_missing = true]
struct Assets;

const IMMUTABLE: &str = "public, max-age=31536000, immutable";

/// The ending of a file that is there in gzip only.
const PACKED: &str = ".gz";

/// A file of the UI as it was built.
struct Asset {
    data: Cow<'static, [u8]>,
    packed: bool,
}

/// Files that were unpacked for a client without gzip, so each is unpacked once. By the place of
/// the packed form in the program, not by the address asked for: `Assets` finds a file under more
/// than one spelling (`assets\x.js`).
struct Unpacked {
    files: BTreeMap<(usize, usize), Bytes>,
    bytes: usize,
    /// The most bytes kept; a file that no longer fits is unpacked every time.
    most: usize,
}

/// The whole interface is about 19 MB unpacked, so all of it fits; the limit is for one that grows.
static UNPACKED: Mutex<Unpacked> = Mutex::new(Unpacked::new(32 * 1024 * 1024));

impl Unpacked {
    const fn new(most: usize) -> Self {
        Self { files: BTreeMap::new(), bytes: 0, most }
    }

    /// The unpacked form of `packed`, which is part of the program and so never changes or moves.
    /// Unpacks without holding the lock, so nobody waits for a file they did not ask for; two that
    /// ask for the same one at first both unpack it.
    fn get(kept: &Mutex<Self>, packed: &'static [u8]) -> std::io::Result<Bytes> {
        let place = (packed.as_ptr().addr(), packed.len());
        if let Some(plain) = kept.lock_or_recover().files.get(&place) {
            return Ok(plain.clone());
        }
        let plain = unpack(packed)?;
        let mut kept = kept.lock_or_recover();
        if kept.bytes + plain.len() <= kept.most && !kept.files.contains_key(&place) {
            kept.bytes += plain.len();
            kept.files.insert(place, plain.clone());
        }
        Ok(plain)
    }
}

fn unpack(packed: &[u8]) -> std::io::Result<Bytes> {
    let mut plain = Vec::new();
    flate2::read::GzDecoder::new(packed).read_to_end(&mut plain)?;
    // Without the spare room the vector grew into, which would be kept as well.
    Ok(Bytes::from(plain.into_boxed_slice()))
}

/// The file behind the address `path`, by the name it has without `PACKED`.
fn asset(path: &str) -> Option<Asset> {
    if path.is_empty() || path.ends_with(PACKED) {
        return None;
    }
    if let Some(file) = Assets::get(path) {
        return Some(Asset { data: file.data, packed: false });
    }
    Assets::get(&format!("{path}{PACKED}")).map(|file| Asset { data: file.data, packed: true })
}

pub async fn static_files(State(state): State<AppState>, headers: HeaderMap, uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    if let Some(file) = asset(path) {
        // Vite puts content-hashed files under assets/; everything else may change per release.
        let cache = if path.starts_with("assets/") { IMMUTABLE } else { "no-cache" };
        return asset_response(path, file, cache, &headers);
    }
    if path.starts_with("assets/") {
        return StatusCode::NOT_FOUND.into_response();
    }
    // Client-side routes (/dashboards/...) all load the app shell.
    let mut res = match Assets::get("index.html") {
        Some(index) => {
            let html = index_html(&String::from_utf8_lossy(&index.data), &state.config.server.base_path);
            file_response("index.html", html.into_bytes(), "no-cache")
        }
        None => (
            StatusCode::SERVICE_UNAVAILABLE,
            "The web UI is not part of this build. Run `npm --prefix ui run build`, then build the server again.",
        )
            .into_response(),
    };
    // The pages of public links and snapshots (`/public/...`) carry their token in the address:
    // search engines leave them out, and no other site learns it as a referrer.
    if path.starts_with("public/") {
        let h = res.headers_mut();
        h.insert("x-robots-tag", axum::http::HeaderValue::from_static("noindex"));
        h.insert(axum::http::header::REFERRER_POLICY, axum::http::HeaderValue::from_static("no-referrer"));
    }
    res
}

/// The app shell for the sub-path `base` (`server.base_path`, empty at the root). The bundle is
/// built with relative addresses (`./assets/...`, ui/vite.config.ts); here they become absolute
/// below the sub-path, so they also hold on a deep link such as `/kalzit/dashboards/x`. The app
/// reads the sub-path from a meta tag (ui/src/lib/basePath.ts).
pub fn index_html(html: &str, base: &str) -> String {
    let html = html.replace("=\"./", &format!("=\"{base}/"));
    if base.is_empty() {
        return html;
    }
    // `base` has only unreserved URL characters (`config::normalize_base_path`), nothing to escape.
    html.replacen("<head>", &format!("<head>\n    <meta name=\"kalzit-base-path\" content=\"{base}\" />"), 1)
}

/// A built file in the form the client takes.
fn asset_response(path: &str, file: Asset, cache: &'static str, asked: &HeaderMap) -> Response {
    if !file.packed {
        return file_response(path, bytes(file.data), cache);
    }
    let gzip = takes_gzip(asked);
    let mut res = if gzip {
        file_response(path, bytes(file.data), cache)
    } else {
        let plain = match file.data {
            Cow::Borrowed(packed) => Unpacked::get(&UNPACKED, packed),
            // A debug build reads the files from disk, where they may be others next time.
            Cow::Owned(packed) => unpack(&packed),
        };
        match plain {
            Ok(plain) => file_response(path, plain, cache),
            Err(e) => {
                tracing::error!(path, error = %e, "a file of the web UI cannot be unpacked");
                return StatusCode::INTERNAL_SERVER_ERROR.into_response();
            }
        }
    };
    let h = res.headers_mut();
    if gzip {
        h.insert(header::CONTENT_ENCODING, HeaderValue::from_static("gzip"));
    }
    // Both forms have one address: a cache in between keeps them apart.
    h.append(header::VARY, HeaderValue::from_static("Accept-Encoding"));
    res
}

/// Embedded files are sent from the program itself, without a copy.
fn bytes(data: Cow<'static, [u8]>) -> Bytes {
    match data {
        Cow::Borrowed(data) => Bytes::from_static(data),
        Cow::Owned(data) => data.into(),
    }
}

/// Whether `Accept-Encoding` allows gzip (RFC 9110, 12.5.3): named, or meant by `*`, and not with
/// the weight 0. Without the header the file goes out unpacked, which everybody can read.
fn takes_gzip(headers: &HeaderMap) -> bool {
    let (mut named, mut any) = (None, None);
    for value in headers.get_all(header::ACCEPT_ENCODING) {
        for item in value.to_str().unwrap_or_default().split(',') {
            let mut parts = item.split(';').map(str::trim);
            let coding = parts.next().unwrap_or_default();
            let weight = parts
                .filter_map(|p| p.split_once('='))
                .find(|(name, _)| name.trim().eq_ignore_ascii_case("q"))
                .map_or(1.0, |(_, q)| q.trim().parse::<f32>().unwrap_or(0.0));
            if coding.eq_ignore_ascii_case("gzip") || coding.eq_ignore_ascii_case("x-gzip") {
                named = Some(weight > 0.0);
            } else if coding == "*" {
                any = Some(weight > 0.0);
            }
        }
    }
    named.or(any).unwrap_or(false)
}

fn file_response(path: &str, data: impl Into<Bytes>, cache: &'static str) -> Response {
    let mime = mime_guess::from_path(path).first_or_octet_stream();
    let mut res = data.into().into_response();
    let h = res.headers_mut();
    // Text the browser would otherwise have to guess the encoding of (the third-party notices).
    let content_type = if mime.type_() == mime_guess::mime::TEXT && mime.get_param("charset").is_none() {
        format!("{mime}; charset=utf-8")
    } else {
        mime.to_string()
    };
    if let Ok(v) = HeaderValue::from_str(&content_type) {
        h.insert(header::CONTENT_TYPE, v);
    }
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static(cache));
    res
}

#[cfg(test)]
mod tests {
    use super::*;

    const BUILT: &str = "<!doctype html>\n<html>\n  <head>\n    <link rel=\"stylesheet\" href=\"./layers.css\" />\n    \
                         <script type=\"module\" crossorigin src=\"./assets/index-abc.js\"></script>\n  </head>\n</html>\n";

    fn asked(accept: &[&'static str]) -> HeaderMap {
        accept.iter().map(|v| (header::ACCEPT_ENCODING, HeaderValue::from_static(v))).collect()
    }

    #[test]
    fn gzip_goes_to_those_who_take_it() {
        for accept in ["gzip", "gzip, deflate, br, zstd", "br;q=1.0, GZIP;q=0.5", "x-gzip", "*", "br;q=0, *;q=0.1"] {
            assert!(takes_gzip(&asked(&[accept])), "{accept}");
        }
        assert!(takes_gzip(&asked(&["br", "gzip"])), "two header lines");
        for accept in ["", "br", "identity", "gzip;q=0", "gzip; q=0.0, *", "*;q=0", "gzip;q=x", "gzipped"] {
            assert!(!takes_gzip(&asked(&[accept])), "{accept}");
        }
        assert!(!takes_gzip(&HeaderMap::new()));
    }

    fn gzip(text: &str) -> Vec<u8> {
        use std::io::Write as _;
        let mut gz = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::best());
        gz.write_all(text.as_bytes()).unwrap();
        gz.finish().unwrap()
    }

    fn same(a: &Bytes, b: &Bytes) -> bool {
        a.as_ptr() == b.as_ptr()
    }

    #[test]
    fn a_file_is_unpacked_once_as_long_as_there_is_room() {
        let kept = Mutex::new(Unpacked::new(10));
        let get = |packed: &'static [u8]| Unpacked::get(&kept, packed).unwrap();

        let a = gzip("123456").leak();
        let first = get(a);
        assert_eq!(first, "123456");
        assert!(same(&first, &get(a)), "the kept form, not another one");

        // Seven more bytes are too many, four are not.
        let b = gzip("1234567").leak();
        let first = get(b);
        assert_eq!(first, "1234567");
        assert!(!same(&first, &get(b)));
        let c = gzip("1234").leak();
        assert!(same(&get(c), &get(c)));
        assert_eq!(kept.lock().unwrap().bytes, 10);
    }

    #[tokio::test]
    async fn another_spelling_of_the_address_keeps_no_second_copy() {
        let packed: &'static [u8] = gzip("const see = 1;").leak();
        let mut answers = Vec::new();
        for path in ["assets/see-12345678.js", "assets\\see-12345678.js"] {
            let file = Asset { data: Cow::Borrowed(packed), packed: true };
            let res = asset_response(path, file, IMMUTABLE, &asked(&["identity"]));
            answers.push(axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap());
        }
        assert_eq!(answers[0], "const see = 1;");
        assert!(same(&answers[0], &answers[1]), "one kept form for both");
    }

    #[tokio::test]
    async fn a_packed_file_goes_out_in_the_form_the_client_takes() {
        let text = "const stadt = \"Zürich\";\n".repeat(200);
        let gz = gzip(&text);
        let answer = |data: Vec<u8>, packed: bool, accept: &'static str| {
            let file = Asset { data: Cow::Owned(data), packed };
            asset_response("assets/a-12345678.js", file, IMMUTABLE, &asked(&[accept]))
        };
        let body = async |r: Response| axum::body::to_bytes(r.into_body(), 1 << 20).await.unwrap();

        let r = answer(gz.clone(), true, "gzip, br");
        assert_eq!(r.headers()[header::CONTENT_ENCODING], "gzip");
        assert_eq!(r.headers()[header::VARY], "Accept-Encoding");
        // The type is the file's, not that of gzip.
        assert_eq!(r.headers()[header::CONTENT_TYPE], "text/javascript; charset=utf-8");
        assert_eq!(r.headers()[header::CACHE_CONTROL], IMMUTABLE);
        assert_eq!(body(r).await, gz);

        let r = answer(gz.clone(), true, "identity");
        assert!(!r.headers().contains_key(header::CONTENT_ENCODING));
        assert_eq!(r.headers()[header::VARY], "Accept-Encoding");
        assert_eq!(body(r).await, text.as_bytes());

        // A picture has one form only.
        let r = answer(b"picture".to_vec(), false, "gzip");
        assert!(!r.headers().contains_key(header::CONTENT_ENCODING));
        assert!(!r.headers().contains_key(header::VARY));
        assert_eq!(body(r).await, "picture");

        assert_eq!(answer(gz[..40].to_vec(), true, "br").status(), StatusCode::INTERNAL_SERVER_ERROR);
    }

    #[test]
    fn the_app_shell_loads_its_files_from_the_root_or_the_sub_path() {
        let root = index_html(BUILT, "");
        assert!(root.contains("href=\"/layers.css\"") && root.contains("src=\"/assets/index-abc.js\""), "{root}");
        assert!(!root.contains("kalzit-base-path"));

        let sub = index_html(BUILT, "/tools/kalzit");
        assert!(sub.contains("href=\"/tools/kalzit/layers.css\""), "{sub}");
        assert!(sub.contains("src=\"/tools/kalzit/assets/index-abc.js\""), "{sub}");
        assert!(sub.contains("<meta name=\"kalzit-base-path\" content=\"/tools/kalzit\" />"), "{sub}");
        assert!(!sub.contains("\"./"));
    }
}
