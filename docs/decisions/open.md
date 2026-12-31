# Open decisions

The owner decides these. A proposal is not a rule: do not change existing pages or APIs for it. Follow the **Until then** line.

## D-01 Touch size of text links

- **Proposal:** a text link that is the only way to open something has a 44px touch area. A link inside a sentence, or one that repeats a button in the same row, has at least 24px.
- **Until then:** leave existing links as they are. UI-21 covers buttons, icon buttons, fields and selects.

## D-02 Secondary heading actions on phones

- **Proposal:** a phone shows at most two secondary heading actions; more go into one `ActionMenu`.
- **Until then:** follow UI-12 and leave existing headings as they are.

## D-03 Module names in Indonesian

- **Question:** keep the present mix of English and Indonesian names, or translate all of them.
- **Until then:** follow TXT-07.

## D-04 API address

- **Written rule:** "API prefix: /api/v1/modules/<module-id>."
- **What the code does:** no module uses that address. Modules call named Supabase functions, such as `sales_activities_list`, through `moduleRpc`. Password Vault uses its own `vaultRpc`, and the `workstel-vault` server function for secrets.
- **Until then:** follow the existing modules (MOD-18).
- **Recommendation:** adopt what the code does and drop the prefix.

## D-05 Error shape

- **Written rule:** "Responses use {data, meta, error}" and "Errors contain code, messageKey, fieldErrors and correlationId."
- **What the code does:** module functions return `{data, meta}`, or `{error: 'CODE'}` with a code such as `ACCESS_DENIED`. The calling module turns the code into a translated message. The `workstel-vault` server function returns `{error: {code, reference}}`. `messageKey` and `fieldErrors` exist nowhere.
- **Until then:** follow the existing modules. SEC-08 still applies.
- **Recommendation:** adopt what the code does.

## D-06 Base record type

- **Written rule:** "Domain records extend BaseRecord."
- **What the code does:** only Password Vault and the module template do. The other modules define their own record types.
- **Until then:** a new module may keep the template's `BaseRecord`; do not rewrite existing types.
- **Recommendation:** make it optional.
