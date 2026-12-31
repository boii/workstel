# Known issues

Pages that do not follow a [rule](rules/README.md) yet. This list is not permission to break the rule in new work.

Known on 26 December 2026. Fix an entry with the next change to that page, then remove it here. Entries marked D-01 or D-02 wait for an [open decision](decisions/open.md); do not change pages for them until then.

- **Links** (D-01): the back link on every module page (28px), the account links in Vault and Sales CRM (17 to 20px), and the room numbers (23px) and sort buttons (17px) in the Room Turnaround list are smaller than the touch size proposed in D-01.
- **Tabs** (CMP-01, CMP-02): Sales CRM keeps its tabs on their own row on desktop. Sales CRM and Room Turnaround tabs have no `aria-label`.
- **Heading actions on phones** (D-02): in AC Care, Casual Attendance, Sales CRM and Room Turnaround they take extra rows above the list. The Recap tab of Casual Attendance shows three.
- **Optional marks missing** (CMP-28): storage location and minimum stock (Bin Card); floor and room type (Room Turnaround); contact fields, room nights, arrival and departure (Sales CRM); origin and the leave note (Casual Attendance); website and notes (Vault).
- **Wording** (TXT-06, TXT-07): AC Care "Atur ulang filter", "Tindakan lain" and "tidak memiliki izin"; Casual Attendance "Aksi lainnya", "tidak memiliki izin", "Isian ini terlalu panjang" and "Contoh" without a colon; Vault "Edit akun", "Nilai terlalu panjang" and "Tersalin"; the profile text that says "Room Turnaround" in Indonesian; the Users hint "atur ulang filter".
- **Dates** (TXT-08): the Vault audit log, the platform audit log and the Vault account detail use the American format in English.
- **Hints under fields** (UI-06): Vuetify draws them at 60% opacity, about 3:1 on white. This affects every form; fix it once in the shared styles.
- **Touch size of chips** (UI-21): the remove icon in `EmptyFilterChips` is about 11px high; fix it once there.
- **Icon buttons without a `title`** (CMP-20): Close in `ModuleDialog`, seven buttons in `App.vue`, and one each in the Sales CRM account detail and the Vault account list. They do have an `aria-label`.
- **Search length** (CMP-04): AC Care (80), Casual Attendance (80 and 100), Vehicle Checklist (100) and Users (254) differ from 150; the dashboard and Vault have no limit. Room Turnaround keeps 10, because it searches room numbers.
- **Breakpoints** (UI-05): Sales CRM has one at 900px for its summary tiles, and `src/styles.css` has one at 360px next to the 359px rule.
- **Paging** (CMP-09): Users (500), AC Care units (1000) and the Casual Attendance day and recap (500) load in one request. The Vault and platform audit logs show the latest 100 without Load more.
