# Wording and language rules (TXT)

How to read these rules: [README.md](README.md).

## Language

- **TXT-01 · MUST** — Write system copy in English first, with matching Indonesian. English is the default and the fallback. On a first visit without a saved choice, a device whose primary language is Indonesian starts in Indonesian; a saved choice always wins. `[manual]`
- **TXT-02 · MUST** — Use typed translation keys for all system copy, labels, validation messages and accessible names, with the same keys in `en.ts` and `id.ts`. The shell still has an older adapter that translates English text; do not use it in a module. `[auto: modules:check, for matching keys]`
- **TXT-03 · MUST** — Never use a translated label as a stored identifier, API value or permission name. `[manual]`
- **TXT-04 · MUST** — Never translate or reformat what people entered. `[manual]`

## Style

- **TXT-05 · MUST** — Use sentence case, short sentences and no exclamation marks. Address the reader as "you" and "Anda". `[manual]`
- **TXT-06 · MUST** — Name the same thing the same way everywhere, using this table. `[manual]`

| English                       | Indonesian                          | Not                         |
| ----------------------------- | ----------------------------------- | --------------------------- |
| Dashboard                     | Dashboard                           | Dasbor                      |
| Password                      | Password                            | Kata sandi                  |
| user                          | pengguna                            | user                        |
| Viewer, Staff, Supervisor     | Pemantau, Staf, Supervisor          | Read/Record/Manage (roles)  |
| Department, All departments   | Departemen, Semua departemen        |                             |
| Add, Edit, Save + thing       | Tambah, Ubah, Simpan + benda        | Edit                        |
| Cancel, Close                 | Batal, Tutup                        |                             |
| Archive, Archived, Restore    | Arsipkan, Diarsipkan, Pulihkan      |                             |
| Active                        | Aktif                               |                             |
| Reset filters                 | Reset filter                        | Atur ulang filter           |
| More actions                  | Aksi lain                           | Tindakan lain, Aksi lainnya |
| Load more, Try again          | Muat lagi, Coba lagi                |                             |
| Needs attention               | Perlu perhatian                     |                             |
| Notes, History, Today, Other  | Catatan, Riwayat, Hari ini, Lainnya |                             |
| Copied                        | Disalin                             | Tersalin                    |
| Example: …                    | Contoh: …                           | Contoh without the colon    |
| This field is required.       | Kolom ini wajib diisi.              |                             |
| This value is too long.       | Isian terlalu panjang.              | Nilai terlalu panjang       |
| Try another search or filter. | Coba pencarian atau filter lain.    |                             |
| You do not have permission …  | Anda tidak punya izin …             | tidak memiliki izin         |

- **TXT-07 · MUST** — Use the module name from the module's own locale. In Indonesian, Bin Card, Vehicle Checklist, Daily Checklist, Sales CRM and Password Vault stay English; the others are Dokumen & SOP, Waktu Siap Kamar, Perawatan AC and Absensi Casual. Keep this mix; do not translate the English names. `[manual]`

## Dates, numbers and units

- **TXT-08 · MUST** — Format with `Intl`, using `id-ID` or `en-GB`, never the bare `id` or `en` (`en` gives the American "Dec 26, 2026, 3:05 PM"). Show the hotel's time zone. `[manual]`
- **TXT-09 · MUST** — Show 24-hour times, 15.05 in Indonesian and 15:05 in English, and medium dates: "26 Des 2026", "26 Dec 2026". `[manual]`
- **TXT-10 · MUST** — Make units follow the reader's language and the number: "1 bottle", "6 bottles", "6 botol". Symbols such as kg stay. `[manual]`
- **TXT-11 · MUST** — Show money in full in rows and details, with its currency. Summaries may shorten it. `[manual]`
