# MVP acceptance (ST-030)

Date: 2026-12-15

Seeded shop: Al-Amin Mobile Service (`stockDeductOn` ON_ADD). Staff `mvp-mgr`, `mvp-desk`, and `mvp-tech` use `SEED_STAFF_PASSWORD` (same as owner seed password in the acceptance run).

| Item | Result | Account |
| --- | --- | --- |
| 1 | pass | mvp-desk |
| 2 | pass | mvp-tech |
| 3 | pass | mvp-tech |
| 4 | pass | owner |
| 5 | pass | mvp-tech |
| 6 | pass | mvp-tech |
| 7 | pass | mvp-mgr |
| 8 | pass | owner |
| 9 | pass | mvp-desk |
| 10 | pass | mvp-desk |

Browser (`http://localhost:3030`, seed password `mvp-browser-2026`): mvp-desk searched `01711111111`, created repair `ST-20261215-0001`, opened claim slip (দাবি কোড G-001, IMEI, BDT advance, shop phone); mvp-tech note, PORT-TYPEC issue, IN_PROGRESS→READY, billing/payments; owner audit filters and delivery; inventory PORT-TYPEC on hand 9.00 after issue; mvp-desk quick sale completed (ST-20261215-0003); `/signup` 404; mvp-mgr staff create (API tests cover Owner 403). Financial void/reconcile covered by `backend/tests/acceptance/mvp.test.ts`.