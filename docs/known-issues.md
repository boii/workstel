# Known issues

Pages that do not follow a [rule](rules/README.md) yet. This list is not permission to break the rule in new work.

Known on 26 December 2026. Fix an entry with the next change to that page, then remove it here.

- **Tabs** (CMP-01, CMP-02): Sales CRM keeps its tabs on their own row on desktop. Sales CRM and Room Turnaround tabs have no `aria-label`.
- **Optional marks missing** (CMP-28): storage location and minimum stock (Bin Card); floor and room type (Room Turnaround); contact fields, room nights, arrival and departure (Sales CRM); origin and the leave note (Casual Attendance); website and notes (Vault).
- **Wording** (TXT-06, TXT-07): AC Care "Atur ulang filter", "Tindakan lain" and "tidak memiliki izin"; Casual Attendance "tidak memiliki izin", "Isian ini terlalu panjang" and "Contoh" without a colon; Vault "Edit akun", "Nilai terlalu panjang" and "Tersalin"; the profile text that says "Room Turnaround" in Indonesian; the Users hint "atur ulang filter".
- **Dates** (TXT-08): the Vault audit log, the platform audit log and the Vault account detail use the American format in English.
- **Cut-off text** (UI-19): in Indonesian on desktop, the 180px filters cut "Semua departemen" and "Semua tingkat stok" short. At 320px, the longest choice buttons do not fit: "Stock opname" (Bin Card) and the fuel levels (Vehicle Checklist). Long Vault usernames end in an ellipsis on phones.
- **Touch size of chips** (UI-21): the remove icon in `EmptyFilterChips` is about 11px high; fix it once there.
- **Touch size of buttons** (UI-21): menu items in `ActionMenu` are 40px high on phones and tablets, and so are the language buttons in Settings on a tablet; the role chips in the AC Care areas dialog are smaller still.
- **Touch size of the logo** (UI-28): the Workstel wordmark link in the header is 30 to 43px high on phones and tablets.
- **Focus after a dialog** (UI-23): after Escape in a `ModuleDialog` the focus goes to the page, not to the control that opened it. Seen in AC Care and Casual Attendance on 31 December 2026; fix it once in `ModuleDialog`.
- **Escape while a message shows** (UI-23): a `ModuleDialog` does not close with Escape while a snackbar is visible, for example after a failed save in Users; Close works, and so does Escape a few seconds later. Seen on 1 January 2027; fix it once for the app's snackbar.
- **Icon buttons without a `title`** (CMP-20): Close in `ModuleDialog`, seven buttons in `App.vue`, and one each in the Sales CRM account detail and the Vault account list. They do have an `aria-label`.
- **Search length** (CMP-04): AC Care (80), Casual Attendance (80 and 100), Vehicle Checklist (100) and Users (254) differ from 150; the dashboard and Vault have no limit. Room Turnaround keeps 10, because it searches room numbers.
- **Breakpoints** (UI-05): Sales CRM has one at 900px for its summary tiles, and `src/styles.css` has one at 360px next to the 359px rule.
- **Paging** (CMP-09): Users (500), AC Care units (1000) and the Casual Attendance day and recap (500) load in one request. The Vault and platform audit logs show the latest 100 without Load more.
