use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::{self, Write},
    path::{Path, PathBuf},
};

const GUIDE: &str = "AGENTS.md";
const INBOX: &str = "Entrada.md";
const DAYS: &str = "Dias";
/// Opens every note of a day. A file without it belongs to someone else and is left alone.
const MARK: &[u8] = b"---\nmizu: day\n";

pub fn is_day(name: &str) -> bool {
    name.len() == 10
        && name.bytes().enumerate().all(|(index, byte)| match index {
            4 | 7 => byte == b'-',
            _ => byte.is_ascii_digit(),
        })
}

fn create(path: &Path, contents: &str) -> io::Result<()> {
    match File::create_new(path) {
        Ok(mut file) => file.write_all(contents.as_bytes()),
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => Ok(()),
        Err(error) => Err(error),
    }
}

/// Moves a finished file into place, so other programs never read half of it.
fn replace(path: &Path, contents: &str) -> io::Result<()> {
    let draft = path.with_extension("tmp");
    fs::write(&draft, contents)?;
    fs::rename(draft, path)
}

/// Where the note of a day is, which never leaves the folder.
fn note_path(folder: &Path, day: &str) -> io::Result<PathBuf> {
    if !is_day(day) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "invalid day"));
    }
    Ok(folder.join(DAYS).join(format!("{day}.md")))
}

/// Prepares the folder, keeping the files it already has, and returns the days with a note.
pub fn open(folder: &Path, guide: &str, inbox: &str) -> io::Result<Vec<String>> {
    let days = folder.join(DAYS);
    fs::create_dir_all(&days)?;
    create(&folder.join(GUIDE), guide)?;
    create(&folder.join(INBOX), inbox)?;
    let mut found = Vec::new();
    for entry in fs::read_dir(days)? {
        let name = entry?.file_name();
        if let Some(day) = name.to_str().and_then(|name| name.strip_suffix(".md"))
            && is_day(day)
        {
            found.push(day.to_owned());
        }
    }
    Ok(found)
}

pub fn write_days(folder: &Path, notes: &BTreeMap<String, String>) -> io::Result<()> {
    fs::create_dir_all(folder.join(DAYS))?;
    for (day, note) in notes {
        let path = note_path(folder, day)?;
        match fs::read(&path) {
            Ok(current) if current == note.as_bytes() || !current.starts_with(MARK) => {}
            Ok(_) => replace(&path, note)?,
            Err(error) if error.kind() == io::ErrorKind::NotFound => replace(&path, note)?,
            Err(error) => return Err(error),
        }
    }
    Ok(())
}

pub fn read_inbox(folder: &Path) -> io::Result<String> {
    match fs::read_to_string(folder.join(INBOX)) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(String::new()),
        result => result,
    }
}

/// Replaces the inbox only if nobody wrote to it since it was read.
pub fn mark_inbox(folder: &Path, before: &str, after: &str) -> io::Result<bool> {
    let unchanged = read_inbox(folder)? == before;
    if unchanged {
        replace(&folder.join(INBOX), after)?;
    }
    Ok(unchanged)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> PathBuf {
        let path = std::env::temp_dir().join(format!("mizu-{name}-{}", std::process::id()));
        fs::create_dir_all(&path).unwrap();
        path
    }

    fn note(day: &str, text: &str) -> BTreeMap<String, String> {
        BTreeMap::from([(day.to_owned(), format!("---\nmizu: day\n---\n{text}"))])
    }

    #[test]
    fn opening_keeps_what_the_folder_has() {
        let folder = folder("open");
        assert!(open(&folder, "guide", "inbox").unwrap().is_empty());
        fs::write(folder.join(INBOX), "mine").unwrap();
        fs::write(folder.join(DAYS).join("ideas.md"), "").unwrap();
        write_days(&folder, &note("2026-12-25", "one")).unwrap();
        assert_eq!(open(&folder, "other", "other").unwrap(), ["2026-12-25"]);
        assert_eq!(read_inbox(&folder).unwrap(), "mine");
        assert_eq!(fs::read_to_string(folder.join(GUIDE)).unwrap(), "guide");
        fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn only_its_own_notes_are_replaced() {
        let folder = folder("notes");
        let path = folder.join(DAYS).join("2026-12-25.md");
        write_days(&folder, &note("2026-12-25", "one")).unwrap();
        write_days(&folder, &note("2026-12-25", "two")).unwrap();
        assert!(fs::read_to_string(&path).unwrap().ends_with("two"));
        fs::write(&path, "my diary").unwrap();
        write_days(&folder, &note("2026-12-25", "three")).unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "my diary");
        assert!(write_days(&folder, &note("../secret", "")).is_err());
        assert_eq!(fs::read_dir(folder.join(DAYS)).unwrap().count(), 1);
        fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn marking_never_loses_a_new_request() {
        let folder = folder("inbox");
        assert_eq!(read_inbox(&folder).unwrap(), "");
        fs::write(folder.join(INBOX), "- [ ] one\n- [ ] two\n").unwrap();
        assert!(!mark_inbox(&folder, "- [ ] one\n", "- [x] one\n").unwrap());
        assert!(mark_inbox(&folder, "- [ ] one\n- [ ] two\n", "- [x] one\n").unwrap());
        assert_eq!(read_inbox(&folder).unwrap(), "- [x] one\n");
        fs::remove_dir_all(&folder).unwrap();
    }
}
