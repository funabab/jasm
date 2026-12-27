import io
import re
import zipfile

WITHOUT_TEXT = re.compile(r"^META-INF|\.(png|gif|jpe?g|midi?|mmf|wav|amr|mp3|m3g|ott|mld|bmp|spf)$", re.I)


def read_files_with_text(jar, largest, most_in_all=float("inf"), skipped=WITHOUT_TEXT):
    read = 0
    with zipfile.ZipFile(io.BytesIO(jar)) as files:
        for entry in files.infolist():
            if entry.is_dir() or entry.file_size > largest or skipped.search(entry.filename):
                continue
            read += entry.file_size
            if read > most_in_all:
                return
            try:
                yield files.read(entry)
            except Exception:
                continue
