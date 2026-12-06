Reading is done and I'm now building the help page. It will be three files: the FAQ content as data, the page, and its stylesheet.

The in-app Help page is built as three files. I haven't run it, so test it in your app before relying on it.

- `config/helpContent.js` holds all the FAQ text. You edit wording here and never touch page code.
- `app/help/page.jsx` is the page at `/help`, with search, topic chips and expandable questions.
- `app/help/help.module.css` is a mobile-first stylesheet. It picks up your app's colours if you have `--border`, `--primary`, `--surface` and `--text-muted` variables, and otherwise uses neutral ones.

**Adding screenshots later.** Put an image in `public/help/` and add one line to the FAQ item in `helpContent.js`:
`screenshot: { src: '/help/add-expense.png', alt: 'The Add expense form', caption: 'Optional' }`
Items without that line show no image. The comment at the top of the file repeats this.

**Contents.** The FAQ covers:
- Getting started: sign-in, admin vs member, install on phone, privacy.
- Daily expenses: add, quick add, edit, delete, search, export, and why transfers are rejected.
- Subscriptions and EMIs.
- Budget Planner.
- Bank reconciliation, written to match what you told me: CSV/XLSX, tested on HDFC and ICICI, nothing auto-created.
- AI Assistant: which questions need no LLM, what is sent for analysis questions, no stored chat.
- Admin-only section: members, lists, reset to defaults, and LLM setup with how to get Gemini and Groq keys.
- Troubleshooting.

**To do on your side**
1. Add a Help link to `NAV_ITEMS` in `lib/masterData.js`, or the page won't be reachable from the menu.
2. Set `SUPPORT_CONTACT` in `helpContent.js`. While it's empty, the "Still stuck?" footer is hidden.
3. Check that the page can read the user's role. It tries `SessionContext` from `AppShell` and reads `member.role`. If your session shape differs, the Admin section shows to everyone with an "Admin only" badge. That's harmless, but adjust the one line in `page.jsx` to hide it from members.
4. Check the UI labels against the app. I only had the codebase doc, so I used generic wording such as "Account", "log option" and "AI settings". Replace them with your real button and menu names.

**Things in the codebase doc that don't match the FAQ**
- **Privacy wording.** You said no merchant-related or specific data goes to the LLM. The doc says merchant names are omitted unless `AI_SEND_MERCHANTS` is on, but property and family-member labels are still sent in the summaries. I wrote "summarized figures, merchant names not sent by default", which is accurate. Don't claim "no specific data" to customers unless you change that.
- **Settings bug.** The doc lists legacy `app_settings.eq('id',1)` reads in the expense, quick-add and mandate routes. Those can silently fall back to default categories, so a household's custom categories might not validate on save. Fix this before onboarding customers, because the FAQ tells admins that custom categories work.
- **Dashboard totals.** Month totals may undercount when a month has more than 25 records. I left this out of the FAQ because it is a bug to fix rather than document.
- **Reconciliation is not saved.** Refreshing loses the review state. The FAQ says so plainly, but you may want to make it durable later.