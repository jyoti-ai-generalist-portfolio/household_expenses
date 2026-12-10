// config/helpContent.js
//
// All text for the in-app Help page lives here. Edit wording freely; the page
// (app/help/page.jsx) just renders this file.
//
// Adding a screenshot later:
//   1. Put the image in  public/help/  (e.g. public/help/add-expense.png)
//   2. On the FAQ item, add:
//        screenshot: { src: '/help/add-expense.png', alt: 'The Add expense form', caption: 'Optional caption' }
//   Items without a `screenshot` simply show no image.
//
// Item shape:
//   { id, q, a: [paragraph, ...], steps?: [string, ...], tip?: string, screenshot? }

// Shown at the bottom of the page. Leave '' to hide the line.
export const SUPPORT_CONTACT = 'jyotiaiupskilling@gmail.com';

export const HELP_SECTIONS = [
  {
    id: 'getting-started',
    title: 'Getting started',
    items: [
      {
        id: 'sign-in',
        q: 'How do I sign in?',
        a: [
          'Household Ledger uses your Google account. You do not create a separate password.',
        ],
        steps: [
          'Open the app and enter the Google email address your household admin registered for you.',
          'Select Continue with Google.',
          'Choose the same Google account on the Google screen and approve.',
          'You land on the Dashboard for your household.',
        ],
        tip: 'The email you type must match the Google account you choose. A different Google account will be refused.',
      },
      {
        id: 'cannot-sign-in',
        q: 'I get an error when I try to sign in. What should I do?',
        a: [
          'Only emails that the household admin has added can sign in. If you see a message asking you to verify your email, check these in order:',
        ],
        steps: [
          'Check the email for typos and make sure it is the Google account you want to use.',
          'Ask your household admin to confirm your email is added under Account, in the household members list.',
          'If you were only just added, wait a minute and try again.',
          'If the admin has confirmed everything and it still fails, contact support (details at the bottom of this page). Your household may have been paused.',
        ],
      },
      {
        id: 'admin-vs-member',
        q: 'What is the difference between an admin and a member?',
        a: [
          'Members can use everything related to day-to-day money: record, search, edit and delete expenses, use quick add, view subscriptions and EMIs, work with budgets, reconcile a bank statement and chat with the assistant.',
          'Admins can do all of that and also manage the household: add or remove people, change the category lists and other settings, and set up the AI assistant. If you cannot see or change a setting, ask your household admin.',
        ],
      },
      {
        id: 'install-phone',
        q: 'Can I use it on my phone like an app?',
        a: [
          'Yes. The app works in your phone browser and is laid out for small screens. On Android Chrome, open the browser menu and choose Install app or Add to Home screen. On iPhone, open the page in Safari, tap Share, then Add to Home Screen.',
        ],
      },
      {
        id: 'privacy',
        q: 'Who can see my household\u2019s data?',
        a: [
          'Your household has its own private database. Only people the admin has added can sign in, and each person only ever sees their own household\u2019s data. Other households cannot see yours.',
        ],
      },
      {
        id: 'sign-out',
        q: 'How do I sign out?',
        a: ['Open the Account page and choose Sign out. Do this on shared devices.'],
      },
    ],
  },

  {
    id: 'expenses',
    title: 'Daily expenses',
    items: [
      {
        id: 'add-expense',
        q: 'How do I add an expense?',
        a: ['Go to Daily Expenses and use the add form.'],
        steps: [
          'Enter the date. You can type it as DD/MM/YYYY.',
          'Pick the category and sub-category.',
          'Enter the merchant or shop name and the amount in rupees. The amount must be more than zero.',
          'Pick the payment mode, who paid, and the property if your household uses it.',
          'Add a note if you like, then save.',
        ],
        tip: 'If the category or payment mode you need is not in the list, ask your admin to add it in Account settings.',
      },
      {
        id: 'quick-add',
        q: 'What is Quick add?',
        a: [
          'Quick add is for things you buy again and again, such as milk, the maid\u2019s salary or fuel. Your household has a set of presets. Choose a preset and the category, merchant, payment mode and usual amount are filled in for you. You can change the amount and date before saving.',
        ],
      },
      {
        id: 'edit-expense',
        q: 'How do I edit an expense?',
        a: [
          'Find the expense in the Daily Expenses list, open it for editing, change what you need and save. Use the search and filters to find older entries.',
        ],
      },
      {
        id: 'delete-expense',
        q: 'How do I delete an expense? Can I undo it?',
        a: [
          'Open the expense in the list and choose Delete. Deleting is permanent and there is no undo, so check the entry before you confirm. If you only entered a wrong amount or category, edit it instead.',
        ],
      },
      {
        id: 'find-expenses',
        q: 'How do I find a particular expense?',
        a: [
          'Use the search box and filters above the list. You can search the merchant and notes text, and narrow by date range, category, sub-category, payment mode, who paid and property. Results load in pages, so scroll or use the next page control to see more.',
        ],
      },
      {
        id: 'export',
        q: 'Can I download my expenses?',
        a: [
          'Yes. Use the export option on Daily Expenses to download as CSV, Excel (XLSX) or PDF. The export follows the filters you have applied, so set the date range and filters first.',
        ],
      },
      {
        id: 'transfers',
        q: 'Why will the app not accept transfers or credit card bill payments?',
        a: [
          'Moving money between your own accounts, or paying a credit card bill, is not spending. The real spending is already recorded from the individual purchases. Counting the bill payment as well would count the same money twice, so entries with a category containing \u201Ctransfer\u201D or \u201Csettlement\u201D are rejected.',
        ],
      },
    ],
  },

  {
    id: 'subscriptions',
    title: 'Subscriptions and EMIs',
    items: [
      {
        id: 'what-are-mandates',
        q: 'What can I track on the Subscriptions & EMIs page?',
        a: [
          'Recurring payments: subscriptions (streaming, apps), EMIs (loans, appliances) and rentals. For each one you record the amount, how often it is billed, the start and end dates and the status. The page works out the monthly equivalent of each commitment, so a yearly plan is shown as a monthly cost, and the next due date.',
        ],
      },
      {
        id: 'auto-record',
        q: 'Are subscription and EMI payments recorded automatically?',
        a: [
          'No. The app does not connect to your bank and does not charge anything. It reminds you what is due. When a payment has actually happened, use the log option on that item to add it to your expenses.',
          'If an expense with the same date and merchant already exists, the app warns you before adding a second one. Only continue if it really is a separate payment.',
        ],
      },
      {
        id: 'finish-emi',
        q: 'My EMI is finished. What should I do?',
        a: [
          'Change its status to Completed. If you do not give an end date, today\u2019s date is used. Completed items stop counting toward your monthly commitments.',
        ],
      },
      {
        id: 'unique-name',
        q: 'It says the name already exists.',
        a: [
          'Each subscription or EMI needs a unique name within your household. Add a distinguishing word, for example \u201CHome loan \u2013 SBI\u201D and \u201CHome loan \u2013 HDFC\u201D.',
        ],
      },
    ],
  },

  {
    id: 'budget',
    title: 'Budget Planner',
    items: [
      {
        id: 'how-budget-works',
        q: 'How does the budget work?',
        a: [
          'You set a yearly budget for each category and sub-category. The planner compares it with what you have actually spent that year. The monthly figure is simply the yearly amount divided equally by 12; the app does not adjust for seasonal months such as festivals or school fees.',
          'Spending in a category that has no budget line still appears, so you can spot unplanned spending.',
        ],
      },
      {
        id: 'budget-from-sheet',
        q: 'Can I create a budget from a spreadsheet of past spending?',
        a: [
          'Yes. Upload an Excel file with your history. The app reads the first worksheet and looks for date, amount and category columns. It leaves out one-off and unusually large items, scales up a part-year, applies a growth allowance and proposes a budget.',
          'This is only a draft. Nothing is saved until you review the numbers, adjust them and save.',
        ],
        tip: 'Keep your data on the first sheet of the workbook, with a header row.',
      },
      {
        id: 'budget-replace',
        q: 'Will saving a budget remove lines I deleted?',
        a: [
          'Saving can replace the whole year. Budget lines for that year that are not in what you save are removed, and saving an empty list clears the entire year. Review the list before you save.',
        ],
      },
    ],
  },

  {
    id: 'reconciliation',
    title: 'Bank reconciliation',
    items: [
      {
        id: 'what-is-reconciliation',
        q: 'What does Bank Reconciliation do?',
        a: [
          'It helps you check your bank statement against your recorded expenses and catch spending you forgot to enter. You bring in a statement, the app lists the debits, and you decide what to do with each one.',
          'The app never creates an expense on its own. Every expense is added only when you choose to add it.',
        ],
      },
      {
        id: 'statement-formats',
        q: 'Which statements and banks work?',
        a: [
          'You can upload CSV or Excel (XLSX) files, or paste the statement text. The feature has been tested with HDFC Bank and ICICI Bank statements.',
          'Other banks may work if the statement has columns for date, description, withdrawals and deposits, but we have not tested them. If the lines look wrong, check every line carefully before logging anything.',
        ],
        tip: 'Download the statement as CSV or XLSX from your bank\u2019s net banking. A PDF statement cannot be used.',
      },
      {
        id: 'reconcile-steps',
        q: 'How do I reconcile a statement?',
        steps: [
          'Open Bank Reconciliation and upload the statement file or paste its contents.',
          'The debit lines from the statement are shown. Transfers and credit card bill payments are left out automatically because they are not spending.',
          'For each line, the app may suggest an existing expense that looks similar. Check the date, amount and merchant yourself to confirm whether it is the same payment.',
          'If you already recorded it, mark it as matched or ignore it.',
          'If you missed it, add it as an expense right from that line. The details from the statement are filled in, so you only pick the category and anything else needed.',
        ],
        a: [],
      },
      {
        id: 'match-suggestion',
        q: 'How accurate are the suggested matches?',
        a: [
          'Suggestions are a hint, not proof. The app compares each line with your most recent expenses and suggests one when the amounts are within about \u20B91. Two different purchases of the same amount can look alike, so always confirm before treating a line as already recorded.',
        ],
      },
      {
        id: 'reconciliation-saved',
        q: 'Is my progress saved? What if I refresh the page?',
        a: [
          'No. The statement lines and your matched or ignored choices are held only in your browser while the page is open. If you refresh or leave the page, you start again with the statement. Expenses you have already added are saved normally and will not be lost.',
          'For a long statement, finish it in one sitting.',
        ],
      },
      {
        id: 'statement-privacy',
        q: 'Is my bank statement uploaded or stored?',
        a: [
          'The statement is read inside your browser to build the list on screen. It is not stored as a file. Only the expenses you choose to add are saved.',
        ],
      },
    ],
  },

  {
    id: 'assistant',
    title: 'AI Assistant',
    items: [
      {
        id: 'open-assistant',
        q: 'Where is the assistant?',
        a: [
          'The chat button floats on every screen, so you can ask a question without leaving what you are doing. There is also a full AI Assistant page in the menu.',
        ],
      },
      {
        id: 'what-to-ask',
        q: 'What can I ask it?',
        a: [
          'Two kinds of questions:',
          'Questions about your numbers, such as how much you spent each month, spending by category, comparing two months, your biggest expenses, how a budget is going, or what your subscriptions cost. These are answered straight from your household\u2019s data. No AI model is used and nothing is sent anywhere.',
          'Analysis questions, such as comparing your spending against a target you give or asking for suggestions on where to cut back. These use the AI model your admin has set up.',
        ],
        tip: 'Try: \u201CHow much did I spend on groceries last month?\u201D, \u201CCompare October and November\u201D, \u201CSuggest where I can save if my monthly target is \u20B960,000.\u201D',
      },
      {
        id: 'assistant-privacy',
        q: 'What information goes to the AI model?',
        a: [
          'Simple data questions never leave your household database. For analysis questions, the app sends summarized figures rather than your individual transactions. Merchant and shop names are not sent unless your admin has turned that option on.',
          'The app keeps only usage counts, such as when a question was asked and how large it was. It does not keep the text of your questions or the answers.',
        ],
      },
      {
        id: 'assistant-not-ai',
        q: 'The assistant gave a plain summary instead of a detailed answer.',
        a: [
          'This happens when the AI model is not set up, has run out of its free daily limit, or did not respond in time. The assistant then falls back to an overview taken straight from your data. Try again later, or ask your admin to check the AI settings.',
        ],
      },
      {
        id: 'chat-history',
        q: 'Will my chat be saved?',
        a: [
          'No. The conversation stays on your screen only while the page is open. Refreshing the page clears it.',
        ],
      },
      {
        id: 'assistant-edit',
        q: 'Can the assistant add or change my expenses?',
        a: ['No. It only reads and explains your data. To add or edit expenses, use the Daily Expenses page.'],
      },
    ],
  },
    {
    id: 'yearly-upload',
    title: 'Yearly Expense Upload',
    adminOnly: true,
    items: [
      {
        id: 'yearly-upload-steps',
        q: 'How do I bulk-import a yearly Excel expense sheet?',
        a: [
          'Admins can import historical or yearly expense ledgers from an Excel workbook (.xlsx or .xls) in one step. The uploader validates categories, payment modes, and family members against your Household Settings and automatically nets out refund rows before inserting.',
        ],
        steps: [
          'Open Yearly Expense Upload (One time) from the left sidebar (or More menu on mobile).',
          'Click Choose File and select your Excel workbook.',
          'Click 1. Clean & Preview Workbook to validate rows and review the Refund Netting Audit and Cleaned Rows tabs.',
          'Optional: Click Download Cleaned Excel to save a copy of the cleaned net rows for your records.',
          'Leave "Allow importing rows that match existing database entries" unchecked to skip duplicates, then click 2. Accept & Insert Net Rows to save the entries to Daily Expenses.',
        ],
        tip: 'Tip: Ensure your Excel values for Category, Sub-Category, Payment Mode, Paid For, and Property Location match your configured values in Account & Admin settings before running the preview.',
      },
      {
        id: 'yearly-upload-refunds',
        q: 'How are refund rows handled during Yearly Expense Upload?',
        a: [
          'Negative or refund entries are automatically matched against their corresponding expense rows and deducted before import so your net totals stay accurate.',
          'You can inspect every matched deduction—including the original amount, deducted refund amount, and final net amount—in the Refund Netting Audit tab before confirming the insert.',
        ],
      },
    ],
  },


  {
    id: 'admin',
    title: 'For admins',
    adminOnly: true,
    items: [
      {
        id: 'add-member',
        q: 'How do I add a family member?',
        steps: [
          'Open Account and find the household members list.',
          'Add the person\u2019s Google email address and choose whether they are a member or an admin.',
          'Ask them to sign in with that same Google account.',
        ],
        a: [],
        tip: 'Each email address can belong to only one household.',
      },
      {
        id: 'remove-member',
        q: 'How do I remove a member or change their role?',
        a: [
          'In the household members list you can remove someone or change them between member and admin. The app will not let you remove or demote the last remaining admin, and you cannot remove yourself. Make someone else an admin first if you want to step down.',
        ],
      },
      {
        id: 'edit-lists',
        q: 'How do I change categories, payment modes, properties and other lists?',
        a: [
          'Open Account and edit the lists there, then save. New choices are available straight away in the expense form.',
          'Renaming or removing a choice does not change expenses, subscriptions or budgets you already saved under the old name. Add the new name and keep using it from now on rather than renaming a category that has history.',
        ],
      },
      {
        id: 'reset-defaults',
        q: 'What does \u201CReset to app default settings\u201D do?',
        a: [
          'It deletes your household\u2019s customized lists and goes back to the standard lists the app shipped with. Your recorded expenses are not deleted, but any custom categories you added will disappear from the dropdowns.',
        ],
      },
      {
        id: 'llm-setup',
        q: 'How do I set up the AI assistant?',
        a: [
          'The assistant\u2019s analysis answers need an AI model that your household registers. Direct data questions work without it. You can set up a main model and an optional backup that takes over if the main one fails.',
        ],
        steps: [
          'Create a free API key with a provider (see the next question).',
          'Open Account and go to the AI settings.',
          'Choose the provider for the main model, enter the model name exactly as the provider lists it, and paste the API key.',
          'Optionally fill in a second provider, model and key as the backup.',
          'Save. Then ask the assistant an analysis question to test it.',
        ],
        tip: 'Once saved, the key is stored encrypted and shown only in masked form. Leave the key box unchanged when you edit other settings and your saved key stays as it is.',
      },
      {
        id: 'free-keys',
        q: 'How do I get a free API key?',
        a: [
          'Gemini (Google): sign in to Google AI Studio at aistudio.google.com with a Google account and create an API key.',
          'Groq: create an account at console.groq.com and create an API key under API Keys.',
          'Both have free tiers, which are good for a household, but they have daily and per-minute limits and the providers can change them. A good setup is Gemini as the main model and Groq as the backup. Read each provider\u2019s terms to see how they treat data sent through the free tier.',
        ],
        tip: 'Keep your API keys private. Anyone who has a key can use your free quota.',
      },
      {
        id: 'llm-timeout-merchants',
        q: 'What are the timeout and merchant-name options?',
        a: [
          'Timeout is how long the assistant waits for the AI model before giving up and trying the backup. The allowed range is 3 to 60 seconds and the default is 12 seconds. Raise it if answers often time out.',
          'The merchant-name option controls whether shop and service names are included in what is sent to the AI model. It is off by default for privacy. Turn it on only if you want more specific suggestions and are comfortable sharing those names with the provider.',
        ],
      },
    ],
  },

  {
    id: 'troubleshooting',
    title: 'Troubleshooting',
    items: [
      {
        id: 'session-expired',
        q: 'The app suddenly asks me to sign in again.',
        a: [
          'Your sign-in session has ended. Sign in again with your Google email. Anything you had not saved in a form will need to be re-entered.',
        ],
      },
      {
        id: 'save-failed',
        q: 'My expense will not save.',
        a: [
          'Look for a message under the form field it is complaining about. Common causes are an amount that is zero or negative, a missing date, a category and sub-category that do not belong together, or a note that is too long. Fix the field and save again. If a save fails with a general error, check your internet connection and try again.',
        ],
      },
      {
        id: 'missing-category',
        q: 'I cannot find the category I need.',
        a: ['Ask your household admin to add it under Account. Once saved, it shows up in the form.'],
      },
      {
        id: 'numbers-look-wrong',
        q: 'The totals do not look right.',
        a: [
          'Check the date range and filters first, since they change what is counted. Remember that transfers and credit card bill payments are intentionally not counted as spending. If it still looks wrong, contact support and tell us which screen and which month.',
        ],
      },
    ],
  },
];
