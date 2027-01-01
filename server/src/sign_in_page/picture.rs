//! The background picture: read by its content, never by its name or the type a request claims, and
//! written again from the few parts a picture needs. What a camera or a program puts around them
//! (EXIF with place and camera, comments, thumbnails, colour profiles, anything after the end) is
//! left behind, as is every part this file does not know. Kalzit does not decode the picture: the
//! limits come from the sizes the file states, which a browser holds it to.

use std::sync::{Arc, Mutex};

use axum::body::Bytes;
use base64::Engine;

use crate::app::AppState;
use crate::error::{ApiError, ApiResult};
use crate::locks::MutexExt;

/// The largest picture, before and after cleaning.
pub const MAX_BYTES: usize = 2 * 1024 * 1024;
/// The longest edge in pixels.
pub const MAX_EDGE: u32 = 4096;

/// A picture as it is stored and served.
#[derive(Debug, PartialEq)]
pub struct Clean {
    pub content_type: &'static str,
    pub bytes: Vec<u8>,
    /// As shown, so after the turn a camera noted.
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Refused {
    /// Not PNG, JPEG or WebP by its signature; SVG files are among these.
    Type,
    /// A PNG, JPEG or WebP that ends early or contradicts itself.
    Damaged,
    TooLarge {
        width: u32,
        height: u32,
    },
    Animated,
    /// A JPEG for print, which browsers show in wrong colours.
    Cmyk,
}

type Cleaned = Result<Clean, Refused>;

pub fn clean(bytes: &[u8]) -> Cleaned {
    if bytes.starts_with(PNG_SIGNATURE) {
        png(bytes)
    } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        jpeg(bytes)
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        webp(bytes)
    } else {
        Err(Refused::Type)
    }
}

fn check_edges(width: u32, height: u32) -> Result<(), Refused> {
    if width == 0 || height == 0 {
        return Err(Refused::Damaged);
    }
    if width > MAX_EDGE || height > MAX_EDGE { Err(Refused::TooLarge { width, height }) } else { Ok(()) }
}

fn take<'a>(rest: &mut &'a [u8], n: usize) -> Result<&'a [u8], Refused> {
    let (taken, left) = rest.split_at_checked(n).ok_or(Refused::Damaged)?;
    *rest = left;
    Ok(taken)
}

fn be16(bytes: &[u8]) -> u32 {
    u32::from(bytes[0]) << 8 | u32::from(bytes[1])
}

fn be32(bytes: &[u8]) -> u32 {
    be16(bytes) << 16 | be16(&bytes[2..])
}

fn le16(bytes: &[u8]) -> u32 {
    u32::from(bytes[0]) | u32::from(bytes[1]) << 8
}

fn le24(bytes: &[u8]) -> u32 {
    le16(bytes) | u32::from(bytes[2]) << 16
}

const PNG_SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";
/// The chunks that make the picture and its colours; none of them holds text.
const PNG_KEPT: &[&[u8]] = &[b"IHDR", b"PLTE", b"tRNS", b"gAMA", b"cHRM", b"sRGB", b"sBIT", b"IDAT", b"IEND"];

fn png(bytes: &[u8]) -> Cleaned {
    let mut rest = &bytes[PNG_SIGNATURE.len()..];
    let mut out = Vec::with_capacity(bytes.len());
    out.extend_from_slice(PNG_SIGNATURE);
    let mut size = None;
    let mut data = false;
    loop {
        let chunk = rest;
        let length = be32(take(&mut rest, 4)?) as usize;
        if length > bytes.len() {
            return Err(Refused::Damaged);
        }
        let name = take(&mut rest, 4)?;
        let body = take(&mut rest, length)?;
        let crc = be32(take(&mut rest, 4)?);
        if (name == b"IHDR") != size.is_none() {
            return Err(Refused::Damaged);
        }
        if !PNG_KEPT.contains(&name) {
            continue;
        }
        let mut sum = flate2::Crc::new();
        sum.update(&chunk[4..8 + length]);
        if sum.sum() != crc {
            return Err(Refused::Damaged);
        }
        match name {
            b"IHDR" => {
                if length != 13 {
                    return Err(Refused::Damaged);
                }
                let (width, height) = (be32(body), be32(&body[4..]));
                check_edges(width, height)?;
                size = Some((width, height));
            }
            b"IDAT" => data = true,
            _ => {}
        }
        out.extend_from_slice(&chunk[..12 + length]);
        if name == b"IEND" {
            break;
        }
    }
    match size {
        Some((width, height)) if data => Ok(Clean { content_type: "image/png", bytes: out, width, height }),
        _ => Err(Refused::Damaged),
    }
}

/// The turn a camera noted (EXIF tag 0x0112), 1 to 8; 1 where there is none.
fn orientation(exif: &[u8]) -> u8 {
    fn read(tiff: &[u8]) -> Option<u8> {
        let little = match tiff.get(..4)? {
            b"II*\0" => true,
            b"MM\0*" => false,
            _ => return None,
        };
        let short =
            |at: usize| tiff.get(at..at.checked_add(2)?).map(|b| if little { le16(b) } else { be16(b) } as usize);
        let long = |at: usize| {
            let (low, high) = (short(at)?, short(at.checked_add(2)?)?);
            Some(if little { high << 16 | low } else { low << 16 | high })
        };
        let start = long(4)?;
        let count = short(start)?;
        (0..count)
            .find_map(|i| {
                let entry = start.checked_add(2 + i * 12)?;
                (short(entry)? == 0x0112 && short(entry + 2)? == 3).then(|| short(entry + 8)).flatten()
            })?
            .try_into()
            .ok()
    }
    exif.strip_prefix(b"Exif\0\0").and_then(read).filter(|o| (1..=8).contains(o)).unwrap_or(1)
}

fn jpeg_segment(out: &mut Vec<u8>, marker: u8, body: &[u8]) {
    out.extend_from_slice(&[0xff, marker]);
    // Every body comes from a segment with a length of 16 bits, or is shorter.
    out.extend_from_slice(&((body.len() + 2) as u16).to_be_bytes());
    out.extend_from_slice(body);
}

fn jpeg(bytes: &[u8]) -> Cleaned {
    let mut rest = &bytes[2..];
    // The tables, frame and scans, without the head, which is written once all is read.
    let mut picture = Vec::with_capacity(bytes.len());
    let mut turn = 1;
    let mut density = None;
    let mut adobe = None;
    let mut size: Option<(u32, u32)> = None;
    let mut scanned = false;
    loop {
        if take(&mut rest, 1)? != [0xff] {
            return Err(Refused::Damaged);
        }
        // A marker may be preceded by any number of fill bytes.
        let marker = loop {
            match take(&mut rest, 1)?[0] {
                0xff => {}
                marker => break marker,
            }
        };
        if marker == 0xd9 {
            break;
        }
        // Markers without a length have no place between segments.
        if matches!(marker, 0x00 | 0x01 | 0xd0..=0xd8) {
            return Err(Refused::Damaged);
        }
        let length = be16(take(&mut rest, 2)?) as usize;
        let body = take(&mut rest, length.checked_sub(2).ok_or(Refused::Damaged)?)?;
        match marker {
            // Baseline, extended and progressive: what browsers read.
            0xc0..=0xc2 => {
                if body.len() < 6 || size.is_some() || body.len() != 6 + 3 * usize::from(body[5]) {
                    return Err(Refused::Damaged);
                }
                match body[5] {
                    1 | 3 => {}
                    4 => return Err(Refused::Cmyk),
                    _ => return Err(Refused::Damaged),
                }
                let (height, width) = (be16(&body[1..]), be16(&body[3..]));
                check_edges(width, height)?;
                size = Some((width, height));
                jpeg_segment(&mut picture, marker, body);
            }
            // Quantization and Huffman tables, restart interval.
            0xc4 | 0xdb | 0xdd => jpeg_segment(&mut picture, marker, body),
            0xda => {
                if size.is_none() {
                    return Err(Refused::Damaged);
                }
                scanned = true;
                jpeg_segment(&mut picture, marker, body);
                // The scan runs to the next marker that is neither a stuffed byte nor a restart.
                let end = rest
                    .windows(2)
                    .position(|w| w[0] == 0xff && !matches!(w[1], 0x00 | 0xff | 0xd0..=0xd7))
                    .ok_or(Refused::Damaged)?;
                picture.extend_from_slice(take(&mut rest, end)?);
            }
            // The other kinds of frame (lossless, hierarchical, arithmetic) and a late height.
            0xc3 | 0xc5..=0xcf | 0xdc | 0xde | 0xdf => return Err(Refused::Damaged),
            // JFIF: only how dense the pixels are, without its thumbnail.
            0xe0 if density.is_none() && body.starts_with(b"JFIF\0") && body.len() >= 14 => {
                let mut head = body[..12].to_vec();
                head.extend_from_slice(&[0, 0]);
                density = Some(head);
            }
            0xe1 if turn == 1 => turn = orientation(body),
            // How Adobe programs turned the colours; without it a browser guesses.
            0xee if adobe.is_none() && body.starts_with(b"Adobe") && body.len() >= 12 => {
                adobe = Some(body[..12].to_vec());
            }
            _ => {}
        }
    }
    let Some((mut width, mut height)) = size.filter(|_| scanned) else { return Err(Refused::Damaged) };
    let mut out = Vec::with_capacity(picture.len() + 80);
    out.extend_from_slice(&[0xff, 0xd8]);
    if let Some(head) = density {
        jpeg_segment(&mut out, 0xe0, &head);
    }
    if turn != 1 {
        // An EXIF block with this one entry.
        let mut exif = b"Exif\0\0II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0".to_vec();
        exif.extend_from_slice(&[turn, 0, 0, 0, 0, 0, 0, 0]);
        jpeg_segment(&mut out, 0xe1, &exif);
        if turn >= 5 {
            std::mem::swap(&mut width, &mut height);
        }
    }
    if let Some(body) = adobe {
        jpeg_segment(&mut out, 0xee, &body);
    }
    out.extend_from_slice(&picture);
    out.extend_from_slice(&[0xff, 0xd9]);
    Ok(Clean { content_type: "image/jpeg", bytes: out, width, height })
}

fn riff_chunk(out: &mut Vec<u8>, name: &[u8], body: &[u8]) {
    out.extend_from_slice(name);
    out.extend_from_slice(&(body.len() as u32).to_le_bytes());
    out.extend_from_slice(body);
    if body.len() % 2 == 1 {
        out.push(0);
    }
}

fn webp(bytes: &[u8]) -> Cleaned {
    let stated = (le16(&bytes[4..]) | le16(&bytes[6..]) << 16) as usize;
    // Anything after the stated end is not part of the picture.
    let mut rest = stated.checked_add(8).and_then(|end| bytes.get(12..end)).ok_or(Refused::Damaged)?;
    let mut canvas = None;
    let mut alpha = None;
    let mut picture: Option<(&[u8], &[u8], u32, u32)> = None;
    while !rest.is_empty() {
        let name = take(&mut rest, 4)?;
        let length = take(&mut rest, 4)?;
        let length = (le16(length) | le16(&length[2..]) << 16) as usize;
        let body = take(&mut rest, length)?;
        if length % 2 == 1 && !rest.is_empty() {
            take(&mut rest, 1)?;
        }
        match name {
            b"VP8X" if canvas.is_none() && body.len() == 10 => {
                if body[0] & 0x02 != 0 {
                    return Err(Refused::Animated);
                }
                canvas = Some((le24(&body[4..]) + 1, le24(&body[7..]) + 1));
            }
            b"ANIM" | b"ANMF" => return Err(Refused::Animated),
            b"ALPH" if alpha.is_none() && picture.is_none() => alpha = Some(body),
            // A key frame with its start code, then 14 bits of width and height.
            b"VP8 " if picture.is_none() => {
                if body.len() < 10 || body[0] & 1 != 0 || body[3..6] != [0x9d, 0x01, 0x2a] {
                    return Err(Refused::Damaged);
                }
                picture = Some((name, body, le16(&body[6..]) & 0x3fff, le16(&body[8..]) & 0x3fff));
            }
            b"VP8L" if picture.is_none() => {
                if body.len() < 5 || body[0] != 0x2f {
                    return Err(Refused::Damaged);
                }
                let bits = le16(&body[1..]) | le16(&body[3..]) << 16;
                picture = Some((name, body, (bits & 0x3fff) + 1, (bits >> 14 & 0x3fff) + 1));
            }
            b"VP8X" | b"ALPH" | b"VP8 " | b"VP8L" => return Err(Refused::Damaged),
            _ => {}
        }
    }
    let Some((name, body, width, height)) = picture else { return Err(Refused::Damaged) };
    check_edges(width, height)?;
    if canvas.is_some_and(|canvas| canvas != (width, height)) {
        return Err(Refused::Damaged);
    }
    let mut out = b"RIFF\0\0\0\0WEBP".to_vec();
    if let Some(alpha) = alpha.filter(|_| name == b"VP8 ") {
        // The extended form, with nothing but the transparency.
        let mut head = vec![0x10, 0, 0, 0];
        head.extend_from_slice(&(width - 1).to_le_bytes()[..3]);
        head.extend_from_slice(&(height - 1).to_le_bytes()[..3]);
        riff_chunk(&mut out, b"VP8X", &head);
        riff_chunk(&mut out, b"ALPH", alpha);
    }
    riff_chunk(&mut out, name, body);
    let size = (out.len() - 8) as u32;
    out[4..8].copy_from_slice(&size.to_le_bytes());
    Ok(Clean { content_type: "image/webp", bytes: out, width, height })
}

/// Type and hash of the picture in use.
pub async fn current<'c, E>(db: E) -> ApiResult<Option<(String, String)>>
where
    E: sqlx::Executor<'c, Database = sqlx::Any>,
{
    Ok(sqlx::query_as("SELECT content_type, sha256 FROM sign_in_pictures WHERE id = 'current'")
        .fetch_optional(db)
        .await?)
}

/// The picture served last, decoded: every visitor of the sign-in page asks for the same one.
#[derive(Default)]
pub struct Cache {
    kept: Mutex<Option<Kept>>,
}

struct Kept {
    sha256: String,
    bytes: Bytes,
}

impl Cache {
    fn get(&self, sha256: &str) -> Option<Bytes> {
        self.kept.lock_or_recover().as_ref().filter(|kept| kept.sha256 == sha256).map(|kept| kept.bytes.clone())
    }
}

/// The bytes of the picture with this hash; `None` when another one took its place meanwhile.
pub async fn bytes(state: &AppState, sha256: &str) -> ApiResult<Option<Bytes>> {
    let cache: &Arc<Cache> = &state.sign_in_picture;
    if let Some(bytes) = cache.get(sha256) {
        return Ok(Some(bytes));
    }
    let row: Option<(String,)> =
        sqlx::query_as("SELECT data FROM sign_in_pictures WHERE id = 'current' AND sha256 = $1")
            .bind(sha256)
            .fetch_optional(&state.read_db)
            .await?;
    let Some((data,)) = row else { return Ok(None) };
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|e| ApiError::internal("sign-in page", format!("the stored picture is not base64: {e}")))?;
    let bytes = Bytes::from(bytes);
    *cache.kept.lock_or_recover() = Some(Kept { sha256: sha256.to_string(), bytes: bytes.clone() });
    Ok(Some(bytes))
}

/// The columns of a picture besides its id.
const COLUMNS: &str = "content_type, data, sha256, width, height, bytes, file_name, updated_by, updated_at";

/// Keeps the current picture as the previous one, for undo, and takes it out of use. Without a
/// current one the previous one goes, so undoing the next upload removes the picture again.
pub async fn retire(tx: &mut sqlx::AnyConnection) -> ApiResult<bool> {
    sqlx::query("DELETE FROM sign_in_pictures WHERE id = 'previous'").execute(&mut *tx).await?;
    let moved = sqlx::query("UPDATE sign_in_pictures SET id = 'previous' WHERE id = 'current'")
        .execute(&mut *tx)
        .await?
        .rows_affected();
    Ok(moved > 0)
}

pub async fn store(
    tx: &mut sqlx::AnyConnection,
    picture: &Clean,
    sha256: &str,
    file_name: &str,
    user_id: &str,
    now: i64,
) -> ApiResult<()> {
    let sql = format!(
        "INSERT INTO sign_in_pictures (id, {COLUMNS}) VALUES ('current', $1, $2, $3, $4, $5, $6, $7, $8, $9) \
         ON CONFLICT (id) DO UPDATE SET content_type = excluded.content_type, data = excluded.data, \
         sha256 = excluded.sha256, width = excluded.width, height = excluded.height, bytes = excluded.bytes, \
         file_name = excluded.file_name, updated_by = excluded.updated_by, updated_at = excluded.updated_at"
    );
    sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(picture.content_type)
        .bind(base64::engine::general_purpose::STANDARD.encode(&picture.bytes))
        .bind(sha256)
        .bind(i64::from(picture.width))
        .bind(i64::from(picture.height))
        .bind(picture.bytes.len() as i64)
        .bind(file_name)
        .bind(user_id)
        .bind(now)
        .execute(tx)
        .await?;
    Ok(())
}

/// The current picture and the previous one change places; false when there is neither.
pub async fn swap(tx: &mut sqlx::AnyConnection) -> ApiResult<bool> {
    let mut moved = 0;
    for (to, from) in [("swap", "current"), ("current", "previous"), ("previous", "swap")] {
        moved += sqlx::query("UPDATE sign_in_pictures SET id = $1 WHERE id = $2")
            .bind(to)
            .bind(from)
            .execute(&mut *tx)
            .await?
            .rows_affected();
    }
    Ok(moved > 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png_chunk(out: &mut Vec<u8>, name: &[u8], body: &[u8]) {
        out.extend_from_slice(&(body.len() as u32).to_be_bytes());
        out.extend_from_slice(name);
        out.extend_from_slice(body);
        let mut sum = flate2::Crc::new();
        sum.update(name);
        sum.update(body);
        out.extend_from_slice(&sum.sum().to_be_bytes());
    }

    fn png_with(width: u32, height: u32, extra: &[(&[u8], &[u8])]) -> Vec<u8> {
        let mut out = PNG_SIGNATURE.to_vec();
        let mut head = [width.to_be_bytes(), height.to_be_bytes()].concat();
        head.extend_from_slice(&[8, 2, 0, 0, 0]);
        png_chunk(&mut out, b"IHDR", &head);
        for (name, body) in extra {
            png_chunk(&mut out, name, body);
        }
        png_chunk(&mut out, b"IDAT", b"pixels");
        png_chunk(&mut out, b"IEND", b"");
        out
    }

    #[test]
    fn a_png_keeps_only_the_picture() {
        let plain = png_with(1280, 720, &[]);
        let clean_one = clean(&plain).unwrap();
        assert_eq!((clean_one.width, clean_one.height, clean_one.content_type), (1280, 720, "image/png"));
        assert_eq!(clean_one.bytes, plain, "nothing to leave out");
        let mut noted = png_with(
            1280,
            720,
            &[(b"tEXt", b"Author\0Ada"), (b"eXIf", b"MM\0*gps"), (b"iCCP", b"x"), (b"acTL", b"12345678")],
        );
        noted.extend_from_slice(b"<script>after the end</script>");
        assert_eq!(clean(&noted).unwrap().bytes, plain);
    }

    #[test]
    fn a_png_that_contradicts_itself_is_refused() {
        let plain = png_with(10, 10, &[]);
        for cut in [9, 20, plain.len() - 13, plain.len() - 1] {
            assert_eq!(clean(&plain[..cut]), Err(Refused::Damaged), "cut at {cut}");
        }
        let mut flipped = plain.clone();
        flipped[17] ^= 1;
        assert_eq!(clean(&flipped), Err(Refused::Damaged), "the sum does not match");
        assert_eq!(clean(&png_with(0, 10, &[])), Err(Refused::Damaged));
        assert_eq!(clean(&png_with(4097, 10, &[])), Err(Refused::TooLarge { width: 4097, height: 10 }));
        assert_eq!(clean(&png_with(10, u32::MAX, &[])), Err(Refused::TooLarge { width: 10, height: u32::MAX }));
        let mut endless = PNG_SIGNATURE.to_vec();
        endless.extend_from_slice(&[0xff, 0xff, 0xff, 0xff, b'I', b'H', b'D', b'R']);
        assert_eq!(clean(&endless), Err(Refused::Damaged));
    }

    fn exif(turn: u8, big: bool) -> Vec<u8> {
        let mut out = b"Exif\0\0".to_vec();
        if big {
            out.extend_from_slice(b"MM\0*\0\0\0\x08\0\x02\x01\x0f\0\x02\0\0\0\x04Cam\0\x01\x12\0\x03\0\0\0\x01\0");
            out.extend_from_slice(&[turn, 0, 0, 0, 0, 0, 0]);
        } else {
            out.extend_from_slice(b"II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0");
            out.extend_from_slice(&[turn, 0, 0, 0, 0, 0, 0, 0]);
        }
        out
    }

    /// A JPEG in form, with `segments` before its frame.
    fn jpeg_with(width: u16, height: u16, components: u8, segments: &[(u8, Vec<u8>)]) -> Vec<u8> {
        let mut out = vec![0xff, 0xd8];
        for (marker, body) in segments {
            jpeg_segment(&mut out, *marker, body);
        }
        let mut frame = vec![8];
        frame.extend_from_slice(&height.to_be_bytes());
        frame.extend_from_slice(&width.to_be_bytes());
        frame.push(components);
        for i in 0..components {
            frame.extend_from_slice(&[i + 1, 0x11, 0]);
        }
        jpeg_segment(&mut out, 0xdb, &[0; 65]);
        jpeg_segment(&mut out, 0xc2, &frame);
        // Two scans with a stuffed byte and a restart marker, as in a progressive file.
        for _ in 0..2 {
            jpeg_segment(&mut out, 0xc4, &[0; 20]);
            jpeg_segment(&mut out, 0xda, &[1, 1, 0, 0, 63, 0]);
            out.extend_from_slice(&[0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]);
        }
        out.extend_from_slice(&[0xff, 0xd9]);
        out
    }

    #[test]
    fn a_jpeg_loses_everything_about_the_camera_and_keeps_its_turn() {
        let plain = jpeg_with(1600, 900, 3, &[]);
        assert_eq!(
            clean(&plain).unwrap(),
            Clean { content_type: "image/jpeg", bytes: plain.clone(), width: 1600, height: 900 }
        );
        let mut thumb = b"JFIF\0\x01\x02\x01\0\x48\0\x48\x01\x01".to_vec();
        thumb.extend_from_slice(b"RGB");
        for big in [false, true] {
            let mut noted = jpeg_with(
                1600,
                900,
                3,
                &[
                    (0xe0, thumb.clone()),
                    (0xe1, exif(6, big)),
                    (0xe1, b"http://ns.adobe.com/xap/1.0/\0<x:gps/>".to_vec()),
                    (0xe2, b"ICC_PROFILE\0".to_vec()),
                    (0xed, b"Photoshop 3.0\0".to_vec()),
                    (0xfe, b"taken at home".to_vec()),
                ],
            );
            noted.extend_from_slice(b"hidden behind the end");
            let cleaned = clean(&noted).unwrap();
            assert_eq!((cleaned.width, cleaned.height), (900, 1600), "the turn swaps the edges");
            for left in [&b"Cam"[..], b"RGB", b"gps", b"ICC", b"Photoshop", b"home", b"hidden"] {
                assert!(!cleaned.bytes.windows(left.len()).any(|w| w == left), "{}", String::from_utf8_lossy(left));
            }
            // The cleaned file reads the same again.
            assert_eq!(clean(&cleaned.bytes).unwrap(), cleaned);
        }
    }

    #[test]
    fn a_jpeg_that_contradicts_itself_is_refused() {
        let plain = jpeg_with(100, 100, 3, &[]);
        for cut in [3, 5, 80, plain.len() - 1] {
            assert_eq!(clean(&plain[..cut]), Err(Refused::Damaged), "cut at {cut}");
        }
        assert_eq!(clean(&jpeg_with(100, 100, 4, &[])), Err(Refused::Cmyk));
        assert_eq!(clean(&jpeg_with(5000, 100, 3, &[])), Err(Refused::TooLarge { width: 5000, height: 100 }));
        assert_eq!(clean(&[0xff, 0xd8, 0xff, 0xe0, 0, 1]), Err(Refused::Damaged), "a length below its own size");
        // An EXIF block that points outside itself is no turn, and no crash.
        for start in [0u32, 9, 0x7fff_ffff, u32::MAX] {
            let mut wild = b"Exif\0\0II*\0".to_vec();
            wild.extend_from_slice(&start.to_le_bytes());
            wild.extend_from_slice(&[0xff; 10]);
            assert_eq!(orientation(&wild), 1, "{start}");
        }
    }

    fn webp_with(chunks: &[(&[u8], &[u8])]) -> Vec<u8> {
        let mut out = b"RIFF\0\0\0\0WEBP".to_vec();
        for (name, body) in chunks {
            riff_chunk(&mut out, name, body);
        }
        let size = (out.len() - 8) as u32;
        out[4..8].copy_from_slice(&size.to_le_bytes());
        out
    }

    #[test]
    fn a_webp_keeps_only_the_picture() {
        // 1280 x 720, lossy: frame tag, start code, two times 14 bits.
        let lossy: &[u8] = &[0x10, 0, 0, 0x9d, 0x01, 0x2a, 0x00, 0x05, 0xd0, 0x02, 7];
        let canvas: &[u8] = &[0x2c, 0, 0, 0, 0xff, 0x04, 0, 0xcf, 0x02, 0];
        let plain = webp_with(&[(b"VP8 ", lossy)]);
        let read = clean(&plain).unwrap();
        assert_eq!((read.width, read.height, read.content_type), (1280, 720, "image/webp"));
        assert_eq!(read.bytes, plain);
        let noted = webp_with(&[
            (b"VP8X", canvas),
            (b"ICCP", b"profile"),
            (b"VP8 ", lossy),
            (b"EXIF", b"II*\0gps"),
            (b"XMP ", b"<x/>"),
        ]);
        assert_eq!(clean(&noted).unwrap().bytes, plain);
        // Transparency stays, and with it the extended form.
        let clear = webp_with(&[(b"VP8X", canvas), (b"ALPH", b"abc"), (b"VP8 ", lossy), (b"EXIF", b"gps")]);
        let cleaned = clean(&clear).unwrap();
        assert!(!cleaned.bytes.windows(3).any(|w| w == b"gps"));
        assert_eq!(cleaned.bytes[20], 0x10, "only the transparency is announced");
        assert_eq!(clean(&cleaned.bytes).unwrap(), cleaned);
        // 1280 x 720, lossless.
        let bits: u32 = 1279 | 719 << 14;
        let lossless = [&[0x2f][..], &bits.to_le_bytes()].concat();
        let read = clean(&webp_with(&[(b"VP8L", &lossless)])).unwrap();
        assert_eq!((read.width, read.height), (1280, 720));
    }

    #[test]
    fn a_webp_that_moves_or_contradicts_itself_is_refused() {
        let lossy: &[u8] = &[0x10, 0, 0, 0x9d, 0x01, 0x2a, 0x00, 0x05, 0xd0, 0x02, 7];
        let moving = [&[0x02][..], &[0; 9]].concat();
        assert_eq!(clean(&webp_with(&[(b"VP8X", &moving)])), Err(Refused::Animated));
        assert_eq!(clean(&webp_with(&[(b"ANMF", b"x")])), Err(Refused::Animated));
        let other = [0; 10];
        assert_eq!(clean(&webp_with(&[(b"VP8X", &other), (b"VP8 ", lossy)])), Err(Refused::Damaged));
        assert_eq!(clean(&webp_with(&[(b"VP8 ", lossy), (b"VP8 ", lossy)])), Err(Refused::Damaged));
        assert_eq!(clean(&webp_with(&[])), Err(Refused::Damaged));
        let plain = webp_with(&[(b"VP8 ", lossy)]);
        assert_eq!(clean(&plain[..plain.len() - 1]), Err(Refused::Damaged));
        let mut trailing = plain.clone();
        trailing.extend_from_slice(b"<svg/>");
        assert_eq!(clean(&trailing).unwrap().bytes, plain);
    }

    #[test]
    fn only_pictures_pass_whatever_they_are_called() {
        for other in
            [&b"<svg xmlns=\"http://www.w3.org/2000/svg\"/>"[..], b"GIF89a", b"BM", b"%PDF-1.7", b"", b"\xff\xd8"]
        {
            assert_eq!(clean(other), Err(Refused::Type), "{other:?}");
        }
    }

    /// Any flipped byte is either refused or still a picture; it never ends the server.
    #[test]
    fn broken_files_never_panic() {
        let lossy: &[u8] = &[0x10, 0, 0, 0x9d, 0x01, 0x2a, 0x00, 0x05, 0xd0, 0x02, 7];
        for whole in [
            png_with(64, 64, &[(b"tEXt", b"a")]),
            jpeg_with(64, 64, 3, &[(0xe1, exif(6, true))]),
            webp_with(&[(b"VP8X", &[0x10, 0, 0, 0, 0xff, 0x04, 0, 0xcf, 0x02, 0]), (b"ALPH", b"a"), (b"VP8 ", lossy)]),
        ] {
            for at in 0..whole.len() {
                for value in [0x00, 0x01, 0x7f, 0x80, 0xd9, 0xff] {
                    let mut broken = whole.clone();
                    broken[at] = value;
                    let _ = clean(&broken);
                    let _ = clean(&broken[..at]);
                }
            }
        }
    }
}
