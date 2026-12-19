# Record past meetings

The Meetings page now offers **Record past meeting** beside scheduling (inside **More actions** on narrow screens). This uses the existing meeting creation action and store; no migration or storage bucket is needed.

- Enter an actual date on or before today in Asia/Manila. Leave unknown hours and location empty rather than estimating them.
- Entries belong to the **current academic term and its officer roster**. This is not a historical-term import tool.
- Status remains date-derived: earlier dates are Held; same-day entries are Today. This does not introduce an explicit completion status.
- After saving, incompatible filters are cleared and the newly recorded meeting opens in List view.
- Earlier-date meeting details and agenda are locked. Attendance starts Not recorded; the existing version-checked first-entry and reasoned-correction rules remain unchanged.
- Use Records for Minutes and their attachments. This does not automatically link a document to a meeting or add an agenda/minutes editor to the historical creation form.

Normal future scheduling, calendar creation, server authorization, audit history and concurrency protections are unchanged. No existing meeting data is modified by installing this feature.

Validation: the new unit suite covers date rules, Manila midnight, unknown times and saved-record navigation; existing meeting/history/attendance suites remain applicable. The two sandbox E2E cases are explicitly included in test:e2e:ci. Review evidence must distinguish mocked browser visual/interaction checks from hosted sandbox integration.
