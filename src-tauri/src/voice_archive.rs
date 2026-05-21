use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct VoiceEntry {
    pub date: String,
    pub filename: String,
    pub audio_path: String,
    pub transcript_path: Option<String>,
    pub has_transcript: bool,
    pub size_bytes: Option<u64>,
}

const AUDIO_EXTENSIONS: &[&str] = &["mp3", "wav", "m4a", "ogg", "flac", "aac", "opus", "wma"];

/// Создаёт корневую папку voice-archive (идемпотентно).
pub fn init_voice_archive(archive_path: &Path) -> Result<(), String> {
    std::fs::create_dir_all(archive_path)
        .map_err(|e| format!("Не удалось создать папку архива: {e}"))
}

/// Возвращает все записи из voice-archive/YYYY/MM/, отсортированные по дате (новые сверху).
pub fn list_voice_archive(archive_path: &Path) -> Result<Vec<VoiceEntry>, String> {
    if !archive_path.exists() {
        return Ok(vec![]);
    }

    let mut entries = Vec::new();

    for year_dir in read_dir_sorted(archive_path)? {
        if !year_dir.is_dir() { continue; }
        let year_name = match year_dir.file_name() {
            Some(n) => n.to_string_lossy().to_string(),
            None => continue,
        };
        if year_name.len() != 4 || !year_name.chars().all(|c| c.is_ascii_digit()) { continue; }

        for month_dir in read_dir_sorted(&year_dir)? {
            if !month_dir.is_dir() { continue; }
            let month_name = match month_dir.file_name() {
                Some(n) => n.to_string_lossy().to_string(),
                None => continue,
            };
            if month_name.len() != 2 || !month_name.chars().all(|c| c.is_ascii_digit()) { continue; }

            for file in read_dir_sorted(&month_dir)? {
                if file.is_dir() { continue; }
                let ext = file.extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("")
                    .to_lowercase();
                if !AUDIO_EXTENSIONS.contains(&ext.as_str()) { continue; }

                let fname = match file.file_name() {
                    Some(n) => n.to_string_lossy().to_string(),
                    None => continue,
                };
                let date = extract_date_from_filename(&fname)
                    .unwrap_or_else(|| format!("{}-{}-01", year_name, month_name));

                let transcript_path = file.with_extension("md");
                let has_transcript = transcript_path.exists();
                let size_bytes = file.metadata().ok().map(|m| m.len());

                entries.push(VoiceEntry {
                    date,
                    filename: fname,
                    audio_path: file.to_string_lossy().to_string(),
                    transcript_path: if has_transcript {
                        Some(transcript_path.to_string_lossy().to_string())
                    } else {
                        None
                    },
                    has_transcript,
                    size_bytes,
                });
            }
        }
    }

    entries.sort_by(|a, b| b.date.cmp(&a.date).then(b.filename.cmp(&a.filename)));
    Ok(entries)
}

/// Ищет по тексту транскриптов, возвращает записи с совпадением.
pub fn search_voice_archive(archive_path: &Path, query: &str) -> Result<Vec<VoiceEntry>, String> {
    let all = list_voice_archive(archive_path)?;
    if query.trim().is_empty() {
        return Ok(all);
    }
    let q = query.to_lowercase();
    Ok(all
        .into_iter()
        .filter(|entry| {
            if let Some(ref tp) = entry.transcript_path {
                std::fs::read_to_string(tp)
                    .map(|text| text.to_lowercase().contains(&q))
                    .unwrap_or(false)
            } else {
                false
            }
        })
        .collect())
}

/// Читает содержимое транскрипта по пути.
pub fn read_voice_transcript(transcript_path: &str) -> Result<String, String> {
    std::fs::read_to_string(transcript_path)
        .map_err(|e| format!("Не удалось прочитать транскрипт: {e}"))
}

// ── Транскрипция (T10) ────────────────────────────────────────────────────────

/// Транскрибирует один файл из архива через Whisper.cpp.
/// Сохраняет `.md` рядом с аудио, возвращает текст транскрипта.
/// Таймкоды сохраняются в формате `[HH:MM:SS]` для кликабельного плеера.
pub fn transcribe_archive_file(
    audio_path: &Path,
    whisper_bin_path: &str,
    whisper_model_path: &str,
    ffmpeg_path: &str,
) -> Result<String, String> {
    if whisper_bin_path.is_empty() || whisper_model_path.is_empty() {
        return Err("Whisper не настроен. Укажите пути в Настройках → Голосовой ввод.".into());
    }

    const WHISPER_NATIVE: &[&str] = &["wav", "mp3", "ogg", "flac"];

    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);

    let orig_ext = audio_path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("wav")
        .to_lowercase();

    // Шаг 1: путь с кириллицей/спецсимволами — копируем в temp с ASCII-именем.
    let ascii_tmp: Option<PathBuf> = if audio_path.to_str().map_or(true, |s| !s.is_ascii()) {
        let tmp = std::env::temp_dir().join(format!("whisper_src_{ts}.{orig_ext}"));
        std::fs::copy(audio_path, &tmp)
            .map_err(|e| format!("Не удалось создать временный файл: {e}"))?;
        Some(tmp)
    } else {
        None
    };

    let after_ascii = ascii_tmp.as_deref().unwrap_or(audio_path);

    // Шаг 2: формат не поддерживается whisper-cli — конвертируем в WAV через ffmpeg.
    // Поддерживаемые форматы: wav, mp3, ogg, flac.
    let wav_tmp: Option<PathBuf> = if !WHISPER_NATIVE.contains(&orig_ext.as_str()) {
        let wav = std::env::temp_dir().join(format!("whisper_wav_{ts}.wav"));
        let ffmpeg_bin = if ffmpeg_path.is_empty() { "ffmpeg" } else { ffmpeg_path };
        let conv = std::process::Command::new(ffmpeg_bin)
            .args([
                "-i", after_ascii.to_str().unwrap_or(""),
                "-ar", "16000",
                "-ac", "1",
                "-c:a", "pcm_s16le",
                wav.to_str().unwrap_or(""),
                "-y",
            ])
            .output()
            .map_err(|_| {
                format!(
                    "Не удалось запустить ffmpeg{}. \
                     Укажите путь к ffmpeg.exe в Настройках → Голосовой ввод.",
                    if ffmpeg_path.is_empty() { " (не найден в PATH)" } else { "" }
                )
            })?;
        if !conv.status.success() {
            if let Some(ref t) = ascii_tmp { let _ = std::fs::remove_file(t); }
            let err = String::from_utf8_lossy(&conv.stderr);
            return Err(format!("ffmpeg не смог конвертировать файл:\n{}", &err[..err.len().min(300)]));
        }
        Some(wav)
    } else {
        None
    };

    let effective = wav_tmp.as_deref().unwrap_or(after_ascii);

    let output = std::process::Command::new(whisper_bin_path)
        .args([
            "-m", whisper_model_path,
            "-f", effective.to_str().unwrap_or(""),
            "-l", "ru",
            // нет -nt → таймкоды включены в вывод
        ])
        .output();

    // Убираем все временные файлы в любом случае
    if let Some(ref t) = ascii_tmp { let _ = std::fs::remove_file(t); }
    if let Some(ref t) = wav_tmp   { let _ = std::fs::remove_file(t); }

    let output = output.map_err(|e| format!("Не удалось запустить Whisper: {e}"))?;

    // Если whisper завершился с ошибкой — не сохраняем мусорный .md
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let diag = stderr.trim();
        return Err(format!(
            "Whisper завершился с ошибкой:\n{}",
            &diag[..diag.len().min(400)]
        ));
    }

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    let raw = if !stdout.trim().is_empty() { stdout } else { stderr.clone() };
    let text = strip_ansi(&raw);

    let transcript = parse_timestamped_output(&text);

    if transcript.trim().is_empty() {
        let diag = if stderr.trim().is_empty() { "(нет вывода)" } else { stderr.trim() };
        return Err(format!(
            "Whisper не вернул текст. Вывод:\n{}",
            &diag[..diag.len().min(400)]
        ));
    }

    // Сохраняем .md с frontmatter рядом с аудио
    let audio_fname = audio_path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    let now = chrono::Local::now().format("%Y-%m-%dT%H:%M:%S").to_string();
    let md_content = format!(
        "---\ntranscribed_at: {now}\naudio_file: {audio_fname}\n---\n\n{transcript}"
    );
    let md_path = audio_path.with_extension("md");
    std::fs::write(&md_path, &md_content)
        .map_err(|e| format!("Не удалось сохранить транскрипт: {e}"))?;

    Ok(transcript)
}

/// Сохраняет аудиобайты (WAV) в архив как запись дня.
/// Имя файла: `YYYY-MM-DD_HH-MM-SS.wav`
/// Если transcript передан — сохраняет рядом `.md` с frontmatter.
/// Возвращает абсолютный путь к сохранённому аудиофайлу.
pub fn save_recording_for_day(
    archive_path: &Path,
    audio_bytes: &[u8],
    date: &str,                  // YYYY-MM-DD
    transcript: Option<&str>,
) -> Result<String, String> {
    let parts: Vec<&str> = date.splitn(3, '-').collect();
    if parts.len() != 3 {
        return Err(format!("Неверный формат даты: {date}"));
    }
    let target_dir = archive_path.join(parts[0]).join(parts[1]);
    std::fs::create_dir_all(&target_dir)
        .map_err(|e| format!("Не удалось создать папку архива: {e}"))?;

    let time_str = chrono::Local::now().format("%H-%M-%S").to_string();
    let filename = format!("{date}_{time_str}.wav");
    let audio_path = target_dir.join(&filename);

    std::fs::write(&audio_path, audio_bytes)
        .map_err(|e| format!("Не удалось сохранить аудио: {e}"))?;

    if let Some(text) = transcript {
        let now = chrono::Local::now().format("%Y-%m-%dT%H:%M:%S").to_string();
        let md_content = format!(
            "---\ntranscribed_at: {now}\naudio_file: {filename}\n---\n\n{text}"
        );
        let md_path = audio_path.with_extension("md");
        std::fs::write(&md_path, md_content)
            .map_err(|e| format!("Не удалось сохранить транскрипт: {e}"))?;
    }

    Ok(audio_path.to_string_lossy().to_string())
}

/// Парсит вывод Whisper с таймкодами, фильтрует служебные строки.
/// `[00:01:23.450 --> 00:01:27.100]  текст` → `[00:01:23] текст`
/// После парсинга удаляет галлюцинации — повторяющийся текст.
fn parse_timestamped_output(text: &str) -> String {
    let mut lines: Vec<String> = Vec::new();
    for raw_line in text.lines() {
        let t = raw_line.trim();
        if t.is_empty() { continue; }
        if t.starts_with("whisper_") || t.starts_with("main:")
            || t.starts_with("system_info:") || t.starts_with("ggml_")
            || t.starts_with("WARNING") || t.starts_with("log_")
        {
            continue;
        }
        if t.starts_with('[') && t.contains("-->") {
            if let Some(simplified) = simplify_timestamp_line(t) {
                lines.push(simplified);
            }
        } else {
            lines.push(t.to_string());
        }
    }
    filter_hallucinations(lines).join("\n")
}

/// Убирает галлюцинации Whisper: строки, текст которых занимает >40% от всех
/// строк И встречается больше 5 раз, считаются зациклившейся галлюцинацией.
fn filter_hallucinations(lines: Vec<String>) -> Vec<String> {
    if lines.len() < 6 {
        return lines;
    }
    // Считаем частоту текста (без таймкода)
    let mut freq: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    for line in &lines {
        let text = line_text(line);
        *freq.entry(text).or_insert(0) += 1;
    }
    let threshold_count = 5_usize;
    let threshold_pct   = lines.len() * 40 / 100; // 40%
    let hallucinated: std::collections::HashSet<String> = freq
        .into_iter()
        .filter(|(_, c)| *c > threshold_count && *c >= threshold_pct)
        .map(|(t, _)| t)
        .collect();
    if hallucinated.is_empty() {
        return lines;
    }
    lines.into_iter()
        .filter(|l| !hallucinated.contains(&line_text(l)))
        .collect()
}

/// Извлекает текст из строки формата `[HH:MM:SS] текст` или возвращает строку целиком.
fn line_text(line: &str) -> String {
    if line.starts_with('[') {
        if let Some(pos) = line.find("] ") {
            return line[pos + 2..].trim().to_string();
        }
    }
    line.trim().to_string()
}

/// `[00:01:23.450 --> 00:01:27.100]  текст` → `[00:01:23] текст`
fn simplify_timestamp_line(line: &str) -> Option<String> {
    let close = line.find(']')?;
    let bracket = &line[1..close];
    let start_ts = bracket.split("-->").next()?.trim();
    // Обрезаем миллисекунды: "00:01:23.450" → "00:01:23"
    let short_ts = start_ts.split('.').next().unwrap_or(start_ts).trim();
    // Проверяем что формат HH:MM:SS
    if short_ts.split(':').count() != 3 { return None; }
    let text = line[close + 1..].trim();
    if text.is_empty() { return None; }
    Some(format!("[{short_ts}] {text}"))
}

/// Убирает ANSI escape-последовательности из текста.
fn strip_ansi(s: &str) -> String {
    let mut result = String::with_capacity(s.len());
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\x1b' {
            if chars.peek() == Some(&'[') {
                chars.next();
                for ch in chars.by_ref() {
                    if ch.is_ascii_alphabetic() { break; }
                }
            }
        } else {
            result.push(c);
        }
    }
    result
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ImportResult {
    pub imported: Vec<String>,   // имена успешно скопированных файлов
    pub skipped: Vec<String>,    // файлы, которые уже существуют в архиве
    pub errors: Vec<String>,     // ошибки по отдельным файлам
}

/// Импортирует отдельные аудиофайлы в voice-archive/YYYY/MM/.
///
/// Для каждого файла:
/// 1. Парсит дату из имени (YYYY-MM-DD, YYYYMMDD, DD.MM.YYYY).
/// 2. Если не найдена — берёт mtime.
/// 3. Копирует под оригинальным именем, пропускает если уже есть.
pub fn import_audio_files(archive_path: &Path, source_paths: &[String]) -> ImportResult {
    let mut result = ImportResult { imported: vec![], skipped: vec![], errors: vec![] };
    for src_str in source_paths {
        import_one(archive_path, Path::new(src_str), None, &mut result);
    }
    result
}

/// Рекурсивно импортирует все аудиофайлы из source_folder.
///
/// Дата определяется в порядке приоритета:
/// 1. Из имени файла (YYYY-MM-DD, YYYYMMDD, DD.MM.YYYY).
/// 2. Из структуры папок (ищет компоненты пути похожие на год/месяц).
/// 3. mtime файла.
pub fn import_audio_folder(archive_path: &Path, source_folder: &Path) -> ImportResult {
    let mut result = ImportResult { imported: vec![], skipped: vec![], errors: vec![] };
    let mut queue: Vec<PathBuf> = vec![source_folder.to_path_buf()];
    while let Some(dir) = queue.pop() {
        let entries = match std::fs::read_dir(&dir) {
            Ok(e) => e,
            Err(e) => {
                result.errors.push(format!("Не удалось прочитать {}: {e}", dir.display()));
                continue;
            }
        };
        for entry in entries.filter_map(|e| e.ok()) {
            let path = entry.path();
            if path.is_dir() {
                queue.push(path);
            } else {
                let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
                if AUDIO_EXTENSIONS.contains(&ext.as_str()) {
                    let path_hint = extract_date_from_path(&path);
                    import_one(archive_path, &path, path_hint.as_deref(), &mut result);
                }
            }
        }
    }
    result
}

/// Копирует один аудиофайл в архив, определяя дату из имени → path_hint → mtime.
fn import_one(archive_path: &Path, src: &Path, path_hint: Option<&str>, result: &mut ImportResult) {
    let fname = match src.file_name() {
        Some(n) => n.to_string_lossy().to_string(),
        None => {
            result.errors.push(format!("Не удалось определить имя: {}", src.display()));
            return;
        }
    };

    let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    if !AUDIO_EXTENSIONS.contains(&ext.as_str()) {
        result.errors.push(format!("{fname}: неподдерживаемый формат ({ext})"));
        return;
    }

    let date = extract_date_from_filename(&fname)
        .or_else(|| path_hint.map(str::to_owned))
        .or_else(|| mtime_to_date(src))
        .unwrap_or_else(|| chrono::Local::now().format("%Y-%m-%d").to_string());

    let parts: Vec<&str> = date.splitn(3, '-').collect();
    if parts.len() != 3 {
        result.errors.push(format!("{fname}: не удалось разобрать дату '{date}'"));
        return;
    }

    let target_dir = archive_path.join(parts[0]).join(parts[1]);
    if let Err(e) = std::fs::create_dir_all(&target_dir) {
        result.errors.push(format!("{fname}: не удалось создать папку: {e}"));
        return;
    }

    let target = target_dir.join(&fname);
    if target.exists() {
        result.skipped.push(fname);
        return;
    }

    match std::fs::copy(src, &target) {
        Ok(_) => result.imported.push(fname),
        Err(e) => result.errors.push(format!("{fname}: ошибка копирования: {e}")),
    }
}

/// Ищет дату в компонентах пути: год (4 цифры 1990-2100) и месяц (1-12 или русское название).
/// Возвращает YYYY-MM-01 если нашёл год+месяц, или YYYY-01-01 если только год.
pub fn extract_date_from_path(file_path: &Path) -> Option<String> {
    let mut year: Option<u32> = None;
    let mut month: Option<u32> = None;

    let mut current = file_path.parent();
    while let Some(dir) = current {
        if let Some(name) = dir.file_name() {
            let s = name.to_string_lossy();
            let trimmed = s.trim();

            if let Ok(n) = trimmed.parse::<u32>() {
                if n >= 1990 && n <= 2100 && year.is_none() {
                    year = Some(n);
                } else if n >= 1 && n <= 12 && month.is_none() {
                    month = Some(n);
                }
            } else if let Some(m) = parse_month_name(trimmed) {
                if month.is_none() {
                    month = Some(m);
                }
            }
        }
        current = dir.parent();
    }

    match (year, month) {
        (Some(y), Some(m)) => Some(format!("{y:04}-{m:02}-01")),
        (Some(y), None)    => Some(format!("{y:04}-01-01")),
        _                  => None,
    }
}

fn parse_month_name(s: &str) -> Option<u32> {
    match s.to_lowercase().as_str() {
        "январь"   | "jan" | "january"   => Some(1),
        "февраль"  | "feb" | "february"  => Some(2),
        "март"     | "mar" | "march"     => Some(3),
        "апрель"   | "apr" | "april"     => Some(4),
        "май"      | "may"               => Some(5),
        "июнь"     | "jun" | "june"      => Some(6),
        "июль"     | "jul" | "july"      => Some(7),
        "август"   | "aug" | "august"    => Some(8),
        "сентябрь" | "sep" | "september" => Some(9),
        "октябрь"  | "oct" | "october"   => Some(10),
        "ноябрь"   | "nov" | "november"  => Some(11),
        "декабрь"  | "dec" | "december"  => Some(12),
        _ => None,
    }
}

/// Извлекает дату из mtime файла.
fn mtime_to_date(path: &Path) -> Option<String> {
    let mtime = path.metadata().ok()?.modified().ok()?;
    let secs = mtime.duration_since(SystemTime::UNIX_EPOCH).ok()?.as_secs();
    let dt = chrono::DateTime::from_timestamp(secs as i64, 0)?;
    let local: chrono::DateTime<chrono::Local> = dt.into();
    Some(local.format("%Y-%m-%d").to_string())
}

/// Пытается извлечь дату YYYY-MM-DD из имени файла.
/// Поддерживает: YYYY-MM-DD, YYYYMMDD, DD.MM.YYYY.
pub fn extract_date_from_filename(filename: &str) -> Option<String> {
    find_ymd_dashed(filename)
        .or_else(|| find_ymd_compact(filename))
        .or_else(|| find_dmy_dot(filename))
}

fn find_ymd_dashed(s: &str) -> Option<String> {
    let bytes = s.as_bytes();
    for i in 0..bytes.len().saturating_sub(9) {
        if bytes[i + 4] == b'-' && bytes[i + 7] == b'-' {
            let candidate = &s[i..i + 10];
            if is_valid_date(candidate) {
                return Some(candidate.to_string());
            }
        }
    }
    None
}

fn find_ymd_compact(s: &str) -> Option<String> {
    let bytes = s.as_bytes();
    for i in 0..bytes.len().saturating_sub(7) {
        if bytes[i..i + 8].iter().all(|b| b.is_ascii_digit()) {
            let candidate = format!("{}-{}-{}", &s[i..i + 4], &s[i + 4..i + 6], &s[i + 6..i + 8]);
            if is_valid_date(&candidate) {
                return Some(candidate);
            }
        }
    }
    None
}

/// Ищет DD.MM.YYYY (с точками) и возвращает как YYYY-MM-DD.
fn find_dmy_dot(s: &str) -> Option<String> {
    let bytes = s.as_bytes();
    // минимальная длина: D.M.YYYY = 8 символов
    for i in 0..bytes.len().saturating_sub(7) {
        // ищем паттерн ??.??.???? где ? цифры, . точки
        // пробуем сначала DD.MM.YYYY (позиция i, ширина 10)
        if i + 10 <= bytes.len()
            && bytes[i + 2] == b'.'
            && bytes[i + 5] == b'.'
            && bytes[i..i + 2].iter().all(|b| b.is_ascii_digit())
            && bytes[i + 3..i + 5].iter().all(|b| b.is_ascii_digit())
            && bytes[i + 6..i + 10].iter().all(|b| b.is_ascii_digit())
        {
            let candidate = format!("{}-{}-{}", &s[i + 6..i + 10], &s[i + 3..i + 5], &s[i..i + 2]);
            if is_valid_date(&candidate) {
                return Some(candidate);
            }
        }
    }
    None
}

fn is_valid_date(s: &str) -> bool {
    if s.len() != 10 { return false; }
    let parts: Vec<&str> = s.splitn(3, '-').collect();
    if parts.len() != 3 { return false; }
    let year: u32 = parts[0].parse().unwrap_or(0);
    let month: u32 = parts[1].parse().unwrap_or(0);
    let day: u32 = parts[2].parse().unwrap_or(0);
    year >= 1990 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31
}

fn read_dir_sorted(path: &Path) -> Result<Vec<PathBuf>, String> {
    let mut entries: Vec<PathBuf> = std::fs::read_dir(path)
        .map_err(|e| format!("Не удалось прочитать папку {}: {e}", path.display()))?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .collect();
    entries.sort();
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extract_date_dashed_in_filename() {
        assert_eq!(
            extract_date_from_filename("voice_2024-03-15_morning.mp3"),
            Some("2024-03-15".to_string())
        );
    }

    #[test]
    fn extract_date_compact_in_filename() {
        assert_eq!(
            extract_date_from_filename("20241205_evening.wav"),
            Some("2024-12-05".to_string())
        );
    }

    #[test]
    fn extract_date_none_when_no_date() {
        assert_eq!(extract_date_from_filename("recording.mp3"), None);
    }

    #[test]
    fn extract_date_dashed_wins_over_compact() {
        assert_eq!(
            extract_date_from_filename("2024-03-15_20240315.mp3"),
            Some("2024-03-15".to_string())
        );
    }

    #[test]
    fn list_voice_archive_empty_returns_empty() {
        let tmp = tempfile::tempdir().unwrap();
        let result = list_voice_archive(tmp.path()).unwrap();
        assert!(result.is_empty());
    }

    #[test]
    fn list_voice_archive_nonexistent_returns_empty() {
        let result = list_voice_archive(Path::new("/nonexistent/voice-archive")).unwrap();
        assert!(result.is_empty());
    }

    #[test]
    fn list_voice_archive_finds_audio_with_transcript() {
        let tmp = tempfile::tempdir().unwrap();
        let month_dir = tmp.path().join("2024").join("03");
        std::fs::create_dir_all(&month_dir).unwrap();
        std::fs::write(month_dir.join("2024-03-15_morning.mp3"), b"fake audio").unwrap();
        std::fs::write(month_dir.join("2024-03-15_morning.md"), "транскрипт").unwrap();

        let entries = list_voice_archive(tmp.path()).unwrap();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].date, "2024-03-15");
        assert_eq!(entries[0].filename, "2024-03-15_morning.mp3");
        assert!(entries[0].has_transcript);
        assert!(entries[0].transcript_path.is_some());
    }

    #[test]
    fn list_voice_archive_finds_audio_without_transcript() {
        let tmp = tempfile::tempdir().unwrap();
        let month_dir = tmp.path().join("2024").join("03");
        std::fs::create_dir_all(&month_dir).unwrap();
        std::fs::write(month_dir.join("2024-03-15_morning.wav"), b"fake audio").unwrap();

        let entries = list_voice_archive(tmp.path()).unwrap();
        assert_eq!(entries.len(), 1);
        assert!(!entries[0].has_transcript);
        assert!(entries[0].transcript_path.is_none());
    }

    #[test]
    fn list_voice_archive_ignores_non_audio() {
        let tmp = tempfile::tempdir().unwrap();
        let month_dir = tmp.path().join("2024").join("03");
        std::fs::create_dir_all(&month_dir).unwrap();
        std::fs::write(month_dir.join("notes.txt"), b"text").unwrap();
        std::fs::write(month_dir.join("photo.jpg"), b"image").unwrap();
        std::fs::write(month_dir.join("2024-03-15.mp3"), b"audio").unwrap();

        let entries = list_voice_archive(tmp.path()).unwrap();
        assert_eq!(entries.len(), 1);
    }

    #[test]
    fn list_voice_archive_sorted_newest_first() {
        let tmp = tempfile::tempdir().unwrap();
        let d1 = tmp.path().join("2024").join("01");
        let d2 = tmp.path().join("2024").join("03");
        std::fs::create_dir_all(&d1).unwrap();
        std::fs::create_dir_all(&d2).unwrap();
        std::fs::write(d1.join("2024-01-10.mp3"), b"a").unwrap();
        std::fs::write(d2.join("2024-03-20.mp3"), b"b").unwrap();

        let entries = list_voice_archive(tmp.path()).unwrap();
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].date, "2024-03-20");
        assert_eq!(entries[1].date, "2024-01-10");
    }

    #[test]
    fn search_voice_archive_finds_match() {
        let tmp = tempfile::tempdir().unwrap();
        let month_dir = tmp.path().join("2024").join("03");
        std::fs::create_dir_all(&month_dir).unwrap();
        std::fs::write(month_dir.join("2024-03-15.mp3"), b"audio").unwrap();
        std::fs::write(month_dir.join("2024-03-15.md"), "думал о проекте").unwrap();

        let results = search_voice_archive(tmp.path(), "проект").unwrap();
        assert_eq!(results.len(), 1);

        let no_results = search_voice_archive(tmp.path(), "машина").unwrap();
        assert!(no_results.is_empty());
    }

    #[test]
    fn search_voice_archive_empty_query_returns_all() {
        let tmp = tempfile::tempdir().unwrap();
        let month_dir = tmp.path().join("2024").join("03");
        std::fs::create_dir_all(&month_dir).unwrap();
        std::fs::write(month_dir.join("2024-03-15.mp3"), b"audio").unwrap();

        let results = search_voice_archive(tmp.path(), "").unwrap();
        assert_eq!(results.len(), 1);
    }

    #[test]
    fn init_voice_archive_creates_dir() {
        let tmp = tempfile::tempdir().unwrap();
        let archive = tmp.path().join("voice-archive");
        assert!(!archive.exists());
        init_voice_archive(&archive).unwrap();
        assert!(archive.exists());
    }

    #[test]
    fn read_voice_transcript_returns_content() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("test.md");
        std::fs::write(&path, "текст транскрипта").unwrap();
        let content = read_voice_transcript(path.to_str().unwrap()).unwrap();
        assert_eq!(content, "текст транскрипта");
    }

    #[test]
    fn read_voice_transcript_error_on_missing() {
        let result = read_voice_transcript("/nonexistent/file.md");
        assert!(result.is_err());
    }

    #[test]
    fn import_audio_files_copies_to_correct_folder() {
        let src_tmp = tempfile::tempdir().unwrap();
        let archive_tmp = tempfile::tempdir().unwrap();

        let src_file = src_tmp.path().join("2024-03-15_morning.mp3");
        std::fs::write(&src_file, b"audio data").unwrap();

        let result = import_audio_files(archive_tmp.path(), &[src_file.to_string_lossy().to_string()]);
        assert_eq!(result.imported.len(), 1);
        assert!(result.skipped.is_empty());
        assert!(result.errors.is_empty());

        let target = archive_tmp.path().join("2024").join("03").join("2024-03-15_morning.mp3");
        assert!(target.exists());
    }

    #[test]
    fn import_audio_files_skips_duplicate() {
        let src_tmp = tempfile::tempdir().unwrap();
        let archive_tmp = tempfile::tempdir().unwrap();

        let src_file = src_tmp.path().join("2024-03-15.wav");
        std::fs::write(&src_file, b"audio").unwrap();

        let paths = vec![src_file.to_string_lossy().to_string()];
        import_audio_files(archive_tmp.path(), &paths);
        let result2 = import_audio_files(archive_tmp.path(), &paths);

        assert!(result2.imported.is_empty());
        assert_eq!(result2.skipped.len(), 1);
    }

    #[test]
    fn import_audio_files_rejects_non_audio() {
        let src_tmp = tempfile::tempdir().unwrap();
        let archive_tmp = tempfile::tempdir().unwrap();

        let src_file = src_tmp.path().join("notes.txt");
        std::fs::write(&src_file, b"text").unwrap();

        let result = import_audio_files(archive_tmp.path(), &[src_file.to_string_lossy().to_string()]);
        assert_eq!(result.errors.len(), 1);
        assert!(result.imported.is_empty());
    }

    #[test]
    fn import_audio_files_compact_date() {
        let src_tmp = tempfile::tempdir().unwrap();
        let archive_tmp = tempfile::tempdir().unwrap();

        let src_file = src_tmp.path().join("20241205.m4a");
        std::fs::write(&src_file, b"audio").unwrap();

        let result = import_audio_files(archive_tmp.path(), &[src_file.to_string_lossy().to_string()]);
        assert_eq!(result.imported.len(), 1);

        let target = archive_tmp.path().join("2024").join("12").join("20241205.m4a");
        assert!(target.exists());
    }

    #[test]
    fn find_dmy_dot_parses_ddmmyyyy() {
        assert_eq!(
            extract_date_from_filename("01.01.2022.mp3"),
            Some("2022-01-01".to_string())
        );
        assert_eq!(
            extract_date_from_filename("запись 15.08.2023 вечер.wav"),
            Some("2023-08-15".to_string())
        );
    }

    #[test]
    fn find_dmy_dot_rejects_invalid() {
        assert_eq!(extract_date_from_filename("32.01.2022.mp3"), None);
        assert_eq!(extract_date_from_filename("01.13.2022.mp3"), None);
    }

    #[test]
    fn extract_date_from_path_year_month_numeric() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("2022").join("08").join("1 авг.mp3");
        assert_eq!(
            extract_date_from_path(&file),
            Some("2022-08-01".to_string())
        );
    }

    #[test]
    fn extract_date_from_path_russian_month_name() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("2023").join("Август").join("recording.mp3");
        assert_eq!(
            extract_date_from_path(&file),
            Some("2023-08-01".to_string())
        );
    }

    #[test]
    fn extract_date_from_path_year_only() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("2022").join("recording.mp3");
        assert_eq!(
            extract_date_from_path(&file),
            Some("2022-01-01".to_string())
        );
    }

    #[test]
    fn import_audio_folder_recursive() {
        let src_tmp = tempfile::tempdir().unwrap();
        let archive_tmp = tempfile::tempdir().unwrap();

        // Структура: 2022/08/some recording.mp3
        let month_dir = src_tmp.path().join("2022").join("08");
        std::fs::create_dir_all(&month_dir).unwrap();
        std::fs::write(month_dir.join("1 авг.mp3"), b"audio").unwrap();
        std::fs::write(month_dir.join("2 авг.wav"), b"audio2").unwrap();

        let result = import_audio_folder(archive_tmp.path(), src_tmp.path());
        assert_eq!(result.imported.len(), 2);
        assert!(result.errors.is_empty());

        assert!(archive_tmp.path().join("2022").join("08").join("1 авг.mp3").exists());
        assert!(archive_tmp.path().join("2022").join("08").join("2 авг.wav").exists());
    }

    #[test]
    fn import_audio_folder_prefers_filename_date() {
        let src_tmp = tempfile::tempdir().unwrap();
        let archive_tmp = tempfile::tempdir().unwrap();

        // Файл лежит в 2022/08/ но сам называется 01.01.2024
        let month_dir = src_tmp.path().join("2022").join("08");
        std::fs::create_dir_all(&month_dir).unwrap();
        std::fs::write(month_dir.join("01.01.2024.mp3"), b"audio").unwrap();

        let result = import_audio_folder(archive_tmp.path(), src_tmp.path());
        assert_eq!(result.imported.len(), 1);

        // Дата из имени файла (2024-01-01) имеет приоритет над папкой (2022-08)
        assert!(archive_tmp.path().join("2024").join("01").join("01.01.2024.mp3").exists());
    }

    // ── Тесты транскрипции ────────────────────────────────────────────────────

    #[test]
    fn simplify_timestamp_line_standard() {
        let line = "[00:01:23.450 --> 00:01:27.100]  думал о проекте";
        assert_eq!(
            simplify_timestamp_line(line),
            Some("[00:01:23] думал о проекте".to_string())
        );
    }

    #[test]
    fn simplify_timestamp_line_zero_start() {
        let line = "[00:00:00.000 --> 00:00:05.460]  начало записи";
        assert_eq!(
            simplify_timestamp_line(line),
            Some("[00:00:00] начало записи".to_string())
        );
    }

    #[test]
    fn simplify_timestamp_line_empty_text_returns_none() {
        let line = "[00:01:23.450 --> 00:01:27.100]   ";
        assert_eq!(simplify_timestamp_line(line), None);
    }

    #[test]
    fn parse_timestamped_output_keeps_timestamps() {
        let input = "[00:00:00.000 --> 00:00:05.460]  первая мысль\n[00:00:05.460 --> 00:00:08.120]  вторая мысль";
        let result = parse_timestamped_output(input);
        assert_eq!(result, "[00:00:00] первая мысль\n[00:00:05] вторая мысль");
    }

    #[test]
    fn parse_timestamped_output_filters_service_lines() {
        let input = "whisper_init_from_file_with_params_no_state\nmain: processing\n[00:00:01.000 --> 00:00:03.000]  текст";
        let result = parse_timestamped_output(input);
        assert_eq!(result, "[00:00:01] текст");
    }

    #[test]
    fn parse_timestamped_output_handles_plain_text() {
        // Если Whisper выдал текст без таймкодов — оставляем как есть
        let input = "просто текст без таймкодов\nвторая строка";
        let result = parse_timestamped_output(input);
        assert_eq!(result, "просто текст без таймкодов\nвторая строка");
    }

    #[test]
    fn transcribe_archive_file_fails_without_config() {
        let tmp = tempfile::tempdir().unwrap();
        let audio = tmp.path().join("test.mp3");
        std::fs::write(&audio, b"fake").unwrap();
        let result = transcribe_archive_file(&audio, "", "", "");
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("Whisper не настроен"));
    }

    #[test]
    fn filter_hallucinations_removes_dominant_repeat() {
        // 1 нормальная строка + 20 одинаковых галлюцинаций
        let mut lines = vec!["[00:00:00] Привет!".to_string()];
        for i in 1..=20 {
            lines.push(format!("[00:{:02}:00] Дорога - это дождь, а дождь.", i));
        }
        let result = filter_hallucinations(lines);
        assert_eq!(result.len(), 1);
        assert!(result[0].contains("Привет!"));
    }

    #[test]
    fn filter_hallucinations_keeps_real_repetition() {
        // 6 строк, каждая уникальна — ничего не удаляется
        let lines: Vec<String> = (0..6)
            .map(|i| format!("[00:{:02}:00] строка номер {}", i, i))
            .collect();
        let result = filter_hallucinations(lines.clone());
        assert_eq!(result.len(), lines.len());
    }

    #[test]
    fn filter_hallucinations_short_input_unchanged() {
        // Меньше 6 строк — фильтр не применяется
        let lines = vec![
            "[00:00:00] а".to_string(),
            "[00:00:10] а".to_string(),
            "[00:00:20] а".to_string(),
        ];
        let result = filter_hallucinations(lines.clone());
        assert_eq!(result, lines);
    }
}
