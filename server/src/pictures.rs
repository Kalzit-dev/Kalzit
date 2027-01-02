//! Profile pictures (docs/api/profiles.md): reading an uploaded picture safely, making the three
//! small copies Kalzit keeps, and taking a person's picture from their sign-in service.
//!
//! The file is not trusted. Its kind is read from its first bytes, its width and height before
//! anything is unpacked, and it is unpacked under a memory limit, one picture at a time and off the
//! async threads. What is stored is encoded again from the pixels, so nothing else of the file (where
//! it was taken, with which camera, anything hidden in it) is kept.

use std::io::Cursor;
use std::sync::Arc;
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use image::codecs::jpeg::{JpegDecoder, JpegEncoder};
use image::codecs::png::PngDecoder;
use image::codecs::webp::WebPDecoder;
use image::imageops::{self, FilterType};
use image::{DynamicImage, GenericImageView, ImageDecoder, ImageError, ImageFormat, Limits, Rgb, RgbImage, RgbaImage};
use serde_json::json;
use sha2::{Digest, Sha256};

use crate::app::AppState;
use crate::auth::ratelimit::{Capacity, RateLimiter};
use crate::error::{ApiError, ApiResult};

/// The settings, on the server and in an organization.
pub const ENABLED: &str = "collaboration.pictures_enabled";
pub const FROM_SIGN_IN: &str = "collaboration.pictures_from_sign_in";
pub const MAX_BYTES: &str = "collaboration.picture_max_bytes";
pub const ORG_ENABLED: &str = "collaboration.org_pictures_enabled";

/// The sides of the stored copies, in pixels.
pub const SIZES: [u32; 3] = [64, 128, 256];
/// The shortest and longest side a picture may have, and the most pixels.
pub const MIN_SIDE: u32 = 64;
pub const MAX_SIDE: u32 = 10_000;
pub const MAX_PIXELS: u64 = 40_000_000;
/// The most memory the unpacked picture may take.
const MAX_DECODED_BYTES: u64 = 256 * 1024 * 1024;
const JPEG_QUALITY: u8 = 85;

/// Uploads a person may make in `UPLOAD_WINDOW_SECS`.
pub const UPLOADS: u32 = 10;
pub const UPLOAD_WINDOW_SECS: u64 = 3600;
/// How long an upload waits for the pictures before it.
const MAX_WAIT: Duration = Duration::from_secs(10);

/// What the server keeps for profile pictures.
pub struct Pictures {
    pub uploads: RateLimiter,
    /// One picture is unpacked at a time: it may take `MAX_DECODED_BYTES` and more.
    reading: Arc<tokio::sync::Semaphore>,
}

impl Default for Pictures {
    fn default() -> Self {
        Self {
            uploads: RateLimiter::new(UPLOADS, UPLOAD_WINDOW_SECS, Capacity::SMALL),
            reading: Arc::new(tokio::sync::Semaphore::new(1)),
        }
    }
}

/// The square of the picture to keep, in pixels of the picture as it is shown (after its
/// orientation).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Crop {
    pub x: u32,
    pub y: u32,
    pub size: u32,
}

/// Why a file is not taken as a picture.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refused {
    /// Not a PNG, JPEG or WebP file.
    Format,
    Animated,
    Dimensions,
    Unreadable,
    Crop,
}

impl Refused {
    pub fn api(self) -> ApiError {
        match self {
            Self::Format => {
                ApiError::validation("the file is not a PNG, JPEG or WebP picture").because("pictures.format")
            }
            Self::Animated => ApiError::validation("the picture is animated").because("pictures.animated"),
            Self::Dimensions => ApiError::validation(format!(
                "a picture has sides of {MIN_SIDE} to {MAX_SIDE} pixels and at most {} megapixels",
                MAX_PIXELS / 1_000_000
            ))
            .because("pictures.dimensions")
            .param("min", MIN_SIDE)
            .param("max", MAX_SIDE)
            .param("megapixels", MAX_PIXELS / 1_000_000),
            Self::Unreadable => ApiError::validation("the picture cannot be read").because("pictures.unreadable"),
            Self::Crop => ApiError::validation("the square is not inside the picture").with_field("size"),
        }
    }
}

impl From<ImageError> for Refused {
    fn from(e: ImageError) -> Self {
        match e {
            ImageError::Limits(_) => Self::Dimensions,
            _ => Self::Unreadable,
        }
    }
}

/// The copies of one picture, ready to be stored.
#[derive(Clone, Debug)]
pub struct Copies {
    /// JPEG, in the order of `SIZES`.
    pub jpeg: [Vec<u8>; 3],
    /// Over the copies.
    pub sha256: String,
    /// Over the file they were made from.
    pub source_sha256: String,
}

/// Reads `bytes` and makes the copies, once the pictures before it are done.
pub async fn copies(state: &AppState, bytes: Vec<u8>, crop: Option<Crop>) -> ApiResult<Result<Copies, Refused>> {
    let turn = tokio::time::timeout(MAX_WAIT, state.pictures.reading.clone().acquire_owned())
        .await
        .map_err(|_| {
            ApiError::new(
                axum::http::StatusCode::SERVICE_UNAVAILABLE,
                "busy",
                "other pictures are being read; try again in a moment",
            )
        })?
        .map_err(|e| ApiError::internal("pictures", e))?;
    let made = tokio::task::spawn_blocking(move || {
        // Held until the work ends, also when the request is gone by then.
        let _turn = turn;
        make(&bytes, crop)
    })
    .await;
    // A panic of a decoder is a file it cannot read.
    Ok(made.unwrap_or(Err(Refused::Unreadable)))
}

fn make(bytes: &[u8], crop: Option<Crop>) -> Result<Copies, Refused> {
    let picture = decode(bytes)?;
    let (width, height) = picture.dimensions();
    let square = match crop {
        Some(c) => {
            let inside = |start: u32, side: u32| start.checked_add(c.size).is_some_and(|end| end <= side);
            if c.size < MIN_SIDE || !inside(c.x, width) || !inside(c.y, height) {
                return Err(Refused::Crop);
            }
            c
        }
        None => {
            let size = width.min(height);
            Crop { x: (width - size) / 2, y: (height - size) / 2, size }
        }
    };
    let view = picture.view(square.x, square.y, square.size, square.size);
    // First roughly by averaging, which is fast for large pictures, then finely.
    let rough = SIZES[2] * 2;
    let base = if square.size > rough { imageops::thumbnail(&*view, rough, rough) } else { view.to_image() };
    drop(picture);
    let base = on_white(&base);
    let mut jpeg = [const { Vec::new() }; 3];
    for (out, side) in jpeg.iter_mut().zip(SIZES) {
        let small = imageops::resize(&base, side, side, FilterType::Lanczos3);
        JpegEncoder::new_with_quality(out, JPEG_QUALITY).encode_image(&small)?;
    }
    let mut all = Sha256::new();
    jpeg.iter().for_each(|j| all.update(j));
    Ok(Copies { jpeg, sha256: hex::encode(all.finalize()), source_sha256: hash(bytes) })
}

fn hash(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}

/// JPEG has no transparency: what shows through is white.
fn on_white(from: &RgbaImage) -> RgbImage {
    RgbImage::from_fn(from.width(), from.height(), |x, y| {
        let [r, g, b, a] = from.get_pixel(x, y).0;
        let over = |c: u8| ((u32::from(c) * u32::from(a) + 255 * (255 - u32::from(a)) + 127) / 255) as u8;
        Rgb([over(r), over(g), over(b)])
    })
}

/// The pixels, turned the way the file says it is to be shown.
fn decode(bytes: &[u8]) -> Result<DynamicImage, Refused> {
    let file = Cursor::new(bytes);
    match image::guess_format(bytes) {
        Ok(ImageFormat::Png) => {
            let decoder = PngDecoder::with_limits(file, limits())?;
            if decoder.is_apng()? {
                return Err(Refused::Animated);
            }
            pixels(decoder)
        }
        Ok(ImageFormat::Jpeg) => pixels(JpegDecoder::new(file)?),
        Ok(ImageFormat::WebP) => {
            let decoder = WebPDecoder::new(file)?;
            if decoder.has_animation() {
                return Err(Refused::Animated);
            }
            pixels(decoder)
        }
        _ => Err(Refused::Format),
    }
}

fn limits() -> Limits {
    let mut limits = Limits::default();
    limits.max_image_width = Some(MAX_SIDE);
    limits.max_image_height = Some(MAX_SIDE);
    limits.max_alloc = Some(MAX_DECODED_BYTES);
    limits
}

/// Only the header is read so far: nothing is unpacked before its size is known to be fine.
fn pixels(mut decoder: impl ImageDecoder) -> Result<DynamicImage, Refused> {
    let (width, height) = decoder.dimensions();
    if width.min(height) < MIN_SIDE
        || width.max(height) > MAX_SIDE
        || u64::from(width) * u64::from(height) > MAX_PIXELS
        || decoder.total_bytes() > MAX_DECODED_BYTES
    {
        return Err(Refused::Dimensions);
    }
    decoder.set_limits(limits())?;
    let orientation = decoder.orientation()?;
    let mut picture = DynamicImage::from_decoder(decoder)?;
    picture.apply_orientation(orientation);
    Ok(picture)
}

/// Holds the person's row, so changes of their pictures come one after the other.
pub async fn lock(conn: &mut sqlx::AnyConnection, user_id: &str) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE users SET name = name WHERE id = $1").bind(user_id).execute(conn).await?;
    Ok(())
}

/// Stores `copies` as the picture of `user_id` from `provider_id`, or as their own without one.
pub async fn store(
    conn: &mut sqlx::AnyConnection,
    user_id: &str,
    provider_id: Option<&str>,
    copies: &Copies,
    now: i64,
) -> Result<(), sqlx::Error> {
    let [small, medium, large] = copies.jpeg.each_ref().map(|j| STANDARD.encode(j));
    sqlx::query(
        "INSERT INTO profile_pictures (user_id, origin, provider_id, sha256, source_sha256, small, medium, large, \
         updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) \
         ON CONFLICT (user_id, origin) DO UPDATE SET provider_id = excluded.provider_id, sha256 = excluded.sha256, \
         source_sha256 = excluded.source_sha256, small = excluded.small, medium = excluded.medium, \
         large = excluded.large, updated_at = excluded.updated_at",
    )
    .bind(user_id)
    .bind(if provider_id.is_some() { "provider" } else { "own" })
    .bind(provider_id)
    .bind(&copies.sha256)
    .bind(&copies.source_sha256)
    .bind(small)
    .bind(medium)
    .bind(large)
    .bind(now)
    .execute(conn)
    .await?;
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// The picture of the sign-in service

/// The longest address of a picture that is asked.
const MAX_URL_CHARS: usize = 2048;

/// Where a sign-in service says the person's picture is.
#[derive(Clone, Debug)]
pub enum Source {
    Url(String),
    /// Sent along with the sign-in.
    Bytes(Vec<u8>),
    /// In the directory, at the person's entry (its DN).
    Directory(String),
}

impl Source {
    /// Reads a claim or an attribute: an address, a `data:` URL or the picture in base64.
    pub fn parse(raw: &str) -> Option<Self> {
        let raw = raw.trim();
        if raw.starts_with("https://") || raw.starts_with("http://") {
            return (raw.len() <= MAX_URL_CHARS).then(|| Self::Url(raw.to_string()));
        }
        let data = match raw.strip_prefix("data:image/") {
            Some(rest) => rest.split_once(";base64,")?.1,
            None => raw,
        };
        let packed: String = data.split_ascii_whitespace().collect();
        STANDARD.decode(packed).ok().filter(|b| image::guess_format(b).is_ok()).map(Self::Bytes)
    }
}

/// The sign-in service a picture comes from.
#[derive(Clone, Copy)]
pub struct Service<'a> {
    pub provider_id: &'a str,
    pub slug: &'a str,
    /// The issuer of an OpenID Connect provider; other kinds have none that is an address.
    pub issuer: &'a str,
}

/// Takes the picture the service has for `user_id`, in the background: a sign-in neither waits for
/// it nor fails with it. Without a picture there, the one taken before goes. Call it only once the
/// account is known to be the person's.
pub fn after_sign_in(state: &AppState, user_id: &str, from: Service<'_>, source: Option<Source>) {
    let (user_id, provider_id) = (user_id.to_string(), from.provider_id.to_string());
    let (slug, issuer) = (from.slug.to_string(), from.issuer.to_string());
    state.background.spawn({
        let state = state.clone();
        async move {
            let from = Service { provider_id: &provider_id, slug: &slug, issuer: &issuer };
            if let Err(why) = take(&state, &user_id, from, source).await {
                tracing::info!("the profile picture of a sign-in through {slug} was not taken: {why}");
            }
        }
    });
}

async fn take(state: &AppState, user_id: &str, from: Service<'_>, source: Option<Source>) -> Result<(), String> {
    let on = |value: serde_json::Value| value.as_bool().unwrap_or(false);
    let said = |e: ApiError| e.message;
    if !on(crate::settings::get(state, ENABLED).await.map_err(said)?)
        || !on(crate::settings::get(state, FROM_SIGN_IN).await.map_err(said)?)
    {
        return Ok(());
    }
    let max = max_bytes(state).await.map_err(said)?;
    let failed = |e: sqlx::Error| format!("the database: {e}");
    let bytes = match source {
        None => None,
        Some(Source::Bytes(bytes)) => Some(bytes),
        Some(Source::Url(raw)) => {
            let url = crate::sso::oidc::check_endpoint(&raw).ok_or("its address is not an HTTPS address")?;
            let issuer = url::Url::parse(from.issuer).ok();
            let got = state.sso.client(state).picture(url, issuer.as_ref(), max).await;
            Some(got.map_err(|e| e.to_string())?)
        }
        Some(Source::Directory(dn)) => from_directory(state, from.provider_id, &dn).await?,
    };
    let db = state.background.db();
    let Some(bytes) = bytes else {
        let sql = "DELETE FROM profile_pictures WHERE user_id = $1 AND provider_id = $2";
        sqlx::query(sql).bind(user_id).bind(from.provider_id).execute(db).await.map_err(failed)?;
        return Ok(());
    };
    if bytes.len() > max {
        return Err(format!("it has {} bytes", bytes.len()));
    }
    let known: Option<(Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT p.source_sha256, d.refused_source FROM users u \
         LEFT JOIN profile_pictures p ON p.user_id = u.id AND p.provider_id = $1 \
         LEFT JOIN profile_details d ON d.user_id = u.id WHERE u.id = $2",
    )
    .bind(from.provider_id)
    .bind(user_id)
    .fetch_optional(db)
    .await
    .map_err(failed)?;
    let Some((stored, refused)) = known else { return Ok(()) };
    let source = Some(hash(&bytes));
    if source == stored || source == refused {
        return Ok(());
    }
    let copies = copies(state, bytes, None).await.map_err(said)?.map_err(|r| r.api().message)?;
    let now = state.clock.now_ms();
    let mut tx = crate::db::begin(db).await.map_err(|e| e.to_string())?;
    // Removed while it was read? The lock orders this with the removal.
    lock(&mut tx, user_id).await.map_err(failed)?;
    let refused: Option<(Option<String>,)> =
        sqlx::query_as("SELECT refused_source FROM profile_details WHERE user_id = $1")
            .bind(user_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(failed)?;
    if refused.is_some_and(|(r,)| r.as_ref() == Some(&copies.source_sha256)) {
        return Ok(());
    }
    store(&mut tx, user_id, Some(from.provider_id), &copies, now).await.map_err(failed)?;
    let event = crate::audit::AuditEvent {
        org_id: None,
        actor_user_id: None,
        actor_address: None,
        action: "user.picture_from_sign_in",
        resource_type: Some("user"),
        resource_id: Some(user_id),
        summary: json!({ "userId": user_id, "provider": from.slug }),
        at_ms: now,
    };
    crate::audit::record(&mut tx, &event).await.map_err(|e| e.to_string())?;
    crate::db::commit(tx).await.map_err(|e| e.to_string())
}

/// Whether pictures show in the organization: the server's switch decides first.
pub async fn enabled(state: &AppState, org_id: &str) -> ApiResult<bool> {
    let server = crate::settings::get(state, ENABLED).await?.as_bool().unwrap_or(false);
    Ok(server && crate::settings::get_org(state, org_id, ORG_ENABLED).await?.as_bool().unwrap_or(false))
}

/// The largest file, in bytes (`MAX_BYTES`).
pub async fn max_bytes(state: &AppState) -> ApiResult<usize> {
    let set = crate::settings::get(state, MAX_BYTES).await?.as_u64();
    Ok(set.and_then(|n| usize::try_from(n).ok()).unwrap_or(5 * 1024 * 1024))
}

/// `thumbnailPhoto` (Active Directory) or `jpegPhoto` of the entry `dn`, read with the provider's
/// service account.
async fn from_directory(state: &AppState, provider_id: &str, dn: &str) -> Result<Option<Vec<u8>>, String> {
    use crate::sso::{ldap, store};
    let said = |e: ApiError| e.message;
    let provider = store::all(&state.read_db).await.map_err(said)?.into_iter().find(|p| p.id == provider_id);
    let config = provider.ok_or("the sign-in service is gone")?.ldap().map_err(said)?;
    let secret = store::secret(&state.read_db, &state.secrets, provider_id, ldap::BIND_PASSWORD)
        .await
        .map_err(said)?
        .ok_or("the sign-in service has no bind password")?;
    let mut dir = ldap::service(&state.sso.ldap(state), &config, &secret).await.map_err(|e| e.to_string())?;
    let photo = dir.photo(dn).await;
    dir.close().await;
    photo.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ExtendedColorType, ImageEncoder, Rgba};

    fn png(picture: &RgbaImage) -> Vec<u8> {
        let mut out = Vec::new();
        image::codecs::png::PngEncoder::new(&mut out)
            .write_image(picture, picture.width(), picture.height(), ExtendedColorType::Rgba8)
            .unwrap();
        out
    }

    /// Left half red, right half blue.
    fn halves(width: u32, height: u32) -> RgbaImage {
        RgbaImage::from_fn(
            width,
            height,
            |x, _| if x < width / 2 { Rgba([255, 0, 0, 255]) } else { Rgba([0, 0, 255, 255]) },
        )
    }

    fn read(jpeg: &[u8]) -> RgbImage {
        image::load_from_memory_with_format(jpeg, ImageFormat::Jpeg).unwrap().to_rgb8()
    }

    fn is_red(p: &Rgb<u8>) -> bool {
        p.0[0] > 200 && p.0[2] < 60
    }

    fn is_blue(p: &Rgb<u8>) -> bool {
        p.0[2] > 200 && p.0[0] < 60
    }

    fn crc32(data: &[u8]) -> u32 {
        !data.iter().fold(!0u32, |mut crc, byte| {
            crc ^= u32::from(*byte);
            for _ in 0..8 {
                crc = if crc & 1 == 1 { (crc >> 1) ^ 0xedb8_8320 } else { crc >> 1 };
            }
            crc
        })
    }

    fn chunk(kind: &[u8; 4], data: &[u8]) -> Vec<u8> {
        let mut named = kind.to_vec();
        named.extend(data);
        let mut out = (data.len() as u32).to_be_bytes().to_vec();
        out.extend(&named);
        out.extend(crc32(&named).to_be_bytes());
        out
    }

    /// A PNG file that says it has these sides, and `extra` chunks after its header.
    fn claims(width: u32, height: u32, extra: &[u8]) -> Vec<u8> {
        let mut header = width.to_be_bytes().to_vec();
        header.extend(height.to_be_bytes());
        header.extend([8, 6, 0, 0, 0]);
        let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
        out.extend(chunk(b"IHDR", &header));
        out.extend(extra);
        out.extend(chunk(b"IDAT", &[0x78, 0x9c, 0x03, 0, 0, 0, 0, 1]));
        out.extend(chunk(b"IEND", &[]));
        out
    }

    #[test]
    fn makes_three_squares_from_the_middle() {
        let copies = make(&png(&halves(600, 300)), None).unwrap();
        for (jpeg, side) in copies.jpeg.iter().zip(SIZES) {
            let small = read(jpeg);
            assert_eq!(small.dimensions(), (side, side));
            assert!(is_red(small.get_pixel(side / 8, side / 2)));
            assert!(is_blue(small.get_pixel(side - side / 8, side / 2)));
        }
        assert_eq!(copies.sha256.len(), 64);
    }

    #[test]
    fn a_square_can_be_chosen_only_inside_the_picture() {
        let file = png(&halves(600, 300));
        let left = make(&file, Some(Crop { x: 0, y: 0, size: 200 })).unwrap();
        assert!(read(&left.jpeg[2]).pixels().all(is_red));
        for (x, y, size) in [(500, 0, 200), (0, 200, 200), (0, 0, 63), (u32::MAX, 0, 200), (0, 0, u32::MAX)] {
            assert_eq!(make(&file, Some(Crop { x, y, size })).unwrap_err(), Refused::Crop, "{x} {y} {size}");
        }
    }

    #[test]
    fn small_pictures_grow_and_transparency_turns_white() {
        let copies = make(&png(&RgbaImage::from_pixel(64, 64, Rgba([0, 0, 0, 0]))), None).unwrap();
        let large = read(&copies.jpeg[2]);
        assert_eq!(large.dimensions(), (256, 256));
        assert!(large.pixels().all(|p| p.0.iter().all(|c| *c > 250)));
    }

    #[test]
    fn webp_and_jpeg_are_read_too() {
        let rgb = DynamicImage::ImageRgba8(halves(100, 100)).to_rgb8();
        let mut webp = Vec::new();
        image::codecs::webp::WebPEncoder::new_lossless(&mut webp)
            .encode(&rgb, 100, 100, ExtendedColorType::Rgb8)
            .unwrap();
        let mut jpeg = Vec::new();
        JpegEncoder::new(&mut jpeg).encode_image(&rgb).unwrap();
        for file in [webp, jpeg] {
            assert!(is_red(read(&make(&file, None).unwrap().jpeg[0]).get_pixel(8, 32)));
        }
    }

    #[test]
    fn a_huge_picture_is_refused_by_its_header() {
        for (width, height) in [(60_000, 60_000), (10_001, 64), (10_000, 4_001), (63, 500), (u32::MAX >> 1, 64)] {
            assert_eq!(make(&claims(width, height, &[]), None).unwrap_err(), Refused::Dimensions, "{width} {height}");
        }
    }

    #[test]
    fn animated_pictures_are_refused() {
        let mut frames = 2u32.to_be_bytes().to_vec();
        frames.extend(0u32.to_be_bytes());
        assert_eq!(make(&claims(100, 100, &chunk(b"acTL", &frames)), None).unwrap_err(), Refused::Animated);
        // The extended WebP header with the animation flag, then the animation and one frame.
        let mut body = b"WEBPVP8X".to_vec();
        body.extend([10, 0, 0, 0, 0x02, 0, 0, 0, 99, 0, 0, 99, 0, 0]);
        body.extend(b"ANIM\x06\0\0\0\0\0\0\0\0\0");
        body.extend(b"ANMF\x18\0\0\0");
        body.extend([0; 24]);
        let mut file = b"RIFF".to_vec();
        file.extend((body.len() as u32).to_le_bytes());
        file.extend(body);
        assert!(matches!(make(&file, None).unwrap_err(), Refused::Animated | Refused::Unreadable));
    }

    #[test]
    fn other_files_are_refused_whatever_they_are_called() {
        let svg = br#"<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>"#;
        for file in [&svg[..], b"", b"GIF89a\x01\0\x01\0", b"BM\0\0\0\0", b"%PDF-1.7", b"<html></html>"] {
            assert_eq!(make(file, None).unwrap_err(), Refused::Format);
        }
        let whole = png(&halves(100, 100));
        assert_eq!(make(&whole[..60], None).unwrap_err(), Refused::Unreadable);
        assert_eq!(make(&claims(100, 100, &[]), None).unwrap_err(), Refused::Unreadable);
    }

    /// A JPEG of 200 x 100 whose Exif block says how it is turned, with a made-up place in it.
    fn turned(orientation: u8) -> Vec<u8> {
        let mut plain = Vec::new();
        let rgb = DynamicImage::ImageRgba8(halves(200, 100)).to_rgb8();
        JpegEncoder::new_with_quality(&mut plain, 95).encode_image(&rgb).unwrap();
        let mut exif = b"Exif\0\0II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0".to_vec();
        exif.extend([orientation, 0, 0, 0, 0, 0, 0, 0]);
        exif.extend(b"GPS 51.0504 N");
        let mut out = plain[..2].to_vec();
        out.extend([0xff, 0xe1]);
        out.extend((exif.len() as u16 + 2).to_be_bytes());
        out.extend(exif);
        out.extend(&plain[2..]);
        out
    }

    #[test]
    fn the_orientation_is_applied_and_nothing_else_of_the_file_is_kept() {
        let file = turned(6);
        assert!(file.windows(3).any(|w| w == b"GPS"));
        // Turned by 90 degrees the picture is 100 x 200: red above, blue below.
        let copies = make(&file, None).unwrap();
        let large = read(&copies.jpeg[2]);
        assert!(is_red(large.get_pixel(128, 20)) && is_blue(large.get_pixel(128, 236)));
        for jpeg in &copies.jpeg {
            for lost in [&b"GPS"[..], b"Exif"] {
                assert!(!jpeg.windows(lost.len()).any(|w| w == lost));
            }
        }
    }

    #[test]
    fn a_source_is_an_address_or_a_picture() {
        assert!(
            matches!(Source::parse(" https://pictures.example/a.png "), Some(Source::Url(u)) if u.ends_with("a.png"))
        );
        let packed = STANDARD.encode(png(&halves(64, 64)));
        assert!(matches!(Source::parse(&format!("data:image/png;base64,{packed}")), Some(Source::Bytes(_))));
        assert!(matches!(Source::parse(&packed), Some(Source::Bytes(_))));
        let long = format!("https://pictures.example/{}", "a".repeat(MAX_URL_CHARS));
        for none in ["", "Lea", "file:///etc/passwd", "data:text/html;base64,PGI+", "ftp://x/y", long.as_str()] {
            assert!(Source::parse(none).is_none(), "{none}");
        }
    }
}
