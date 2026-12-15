Offline version: works without internet. Keep index.html together with the public/vendor folder.
Hourly rate = اساسي / 30 / 8. Excel export saves a CSV file.

v52: fallback so pages stay hidden even if the Tailwind CDN has not loaded (prevents all pages showing unstyled at once).

v51: red "Reset سلفة" button next to Save Changes sets the سلفة column to 0 for all employees (asks to confirm).

v50: all "Share ... PDF" (WhatsApp) buttons removed; Print buttons unchanged.

v49: Share as PDF renders at 3x resolution with lossless PNG pages (was 2x JPEG), so shared files look like the printed pages. Same page size, margins and page breaks as Print.

v48: Print Attendance now prints one table: each employee with Present / Absent / Vacation days for the selected month, plus totals.

v47: faster start (PDF libraries load only when you share a PDF; icon library pinned) and no more automatic WhatsApp Web pop-up that Chrome asked to allow.

Icon: public/paytrack-icon.png (blue dollar-sign icon) is used as the browser tab icon and apple-touch icon.

The app opens on a Home page with a Payroll button and a PDF button for every month (opens the print dialog; choose Save as PDF). The sidebar has Home and Payroll; opening Payroll reveals Attendance and Column Result Reasons under it.

PayTrack - Column Calculation Breakdown

Open public/index.html in a modern browser (Chrome or Edge).

The Column Result Reasons page now mirrors the payroll table horizontally. Instead of showing standalone result amounts, it displays each visible payroll column's calculation type, saved formula, the formula with current input values substituted, referenced input values, and a plain-language explanation. Manual-entry columns are clearly marked as having no formula.

The selected employee and payroll month control which attendance metrics are substituted into formulas. This is a local browser application; keep a backup of important data before replacing your existing copy.

Employees page (sidebar): lists everyone who works or has worked in the company, with telephone, 1-5 star rating and reason for leaving. Use the Working/Left status and 'Add former employee'. Saved in this browser.

Home page: uses the today_final layout (banner, Payroll and Employee Database cards, Previous Months with Add PDF). Each month card's 'Open / Save PDF' opens the print dialog with the payroll table format of this version. The Employee Database card opens the Employees page (phone, rating, reason for leaving).

Bill Calculator: add or remove sizes (المقاس) with width x length in meters; 'Finish' saves the bill, adds 1 to 'Num cars in week' on the Home page (restarts every Saturday) and clears the counts.
Every Finish is logged with its date. Each month's payroll PDF ends with a 'number of cars in each week' table (weeks run Saturday to Friday; a week that spans two months shows only the cars finished inside that month).
Bill Calculator: the 'Print invoice' button prints an Arabic invoice (فاتورة) in the paper form's format: العدد | فئة | الصنف rows, customer name and an الاجمالي row. Saved bills keep their items and can be reprinted from the TOTAL BILLS list.
Bill Calculator: 'Receipt + calculations' prints an اذن تسليم sheet with each row's calculation (count x size = m2) on the left side and the sum (total m2, x price per meter, total price) under the table. Saved bills have a '+calc' link to reprint it.
TOTAL BILLS card: 'Print all receipts' prints every saved bill as its own receipt with calculations; the last page also adds up all the receipt totals. (Bills saved before items were stored are skipped.)

SHARE TO WHATSAPP (v30)
- Every "Share ... PDF" button now builds a real PDF file and opens the phone's share sheet with the PDF attached
  (pick WhatsApp -> pick the chat). No save-then-send needed.
- Needs: internet the first time (PDF libraries load from cdnjs) and the site opened over https (e.g. when hosted) on a
  phone/tablet. If the browser cannot share files (most desktop browsers), the PDF is saved and WhatsApp Web opens so you can attach it.
- If the share sheet does not open right away, a "PDF ready" box appears: tap "Send via WhatsApp / Share".

v31: Bill Calculator hides the side menu (use the "← Home" button to go back) and its table is slightly smaller.

v32: side menu has an open/close button (‹ ›); payroll table ~12% bigger; bill table slightly smaller; top buttons + payroll buttons scroll sideways in one row.

v33: payroll buttons moved into a scrollable "Payroll Menu" dropdown (like the Print & Employee menu); top Print button bar back to normal.

v34: Payroll Table picker and Payroll Month picker are outside the Payroll Menu (always visible).

v35: Bill Calculator has a "Models (الموديلات)" sub-page (model name + price per m2). Typing a model in the price-per-meter box (or the new Model box) fills the price; the model prints on the invoice beside المطلوب من السيد.

v36: print layout uses fixed line-heights so the Cairo font cannot push the bottom of the receipt onto a 2nd page / off the page.

v37: receipt/invoice print now uses a fixed 186mm layout (independent of the browser window size), meta line is a non-wrapping flex row, table never splits across pages.

v38: payroll table default size 125% with a size slider (− / + and slider, 80%-200%, remembered) in the table header.

v39: slider removed; payroll table fixed at 125% (size is set by the developer on request).

v40: Employees page: "Started working" date column; click a name to open CV window (attach/replace/open/remove PDF + notes). PDFs are kept in this browser (IndexedDB), notes autosave.

v41b: the month summary (end of each month PDF) now lists, for every client, the number of cars in each week and the month total, plus a total row. Cars finished before client names were saved appear as one "unnamed / previous cars" row.
v42b: client names for cars: if a bill is saved/printed before Finish (which clears the name box), Finish now uses that bill's client. Cars already logged without a name are matched to that day's saved bills so their client shows in the Home breakdown and the month summary.
v42c: Home page has a "Num cars in month" card (with cars by client). It counts only the current calendar month, so it starts again from 0 on the 1st; older months stay in their payroll PDF.
v42d: Previous Months on the Home page lists only months that have data (attendance, cars or bills) plus the current month, instead of every month since January.


v43: Home page includes a Weaver Production page. Record each employee's bont output for an 8-hour shift by date. Production is saved locally in the browser, shows daily and monthly employee totals, and is included as an employee-by-employee production table in that month's payroll PDF summary. Months with production data are included in Previous Months.

v44: Weaver Production now records the machine used for each employee/date, regular bont during the 8-hour shift, overtime hours, and bont produced during overtime. Daily rows and monthly totals display these fields. The monthly payroll PDF production section includes machine(s), regular bont, overtime hours, and overtime bont. Existing v43 numeric production records remain readable as regular-shift bont; their overtime and machine fields default to blank/zero.


v45: "Theme color" button (top bar and Home page, next to Dark mode). Pick any color (presets, color wheel, or hex code); buttons, sidebar, Home banner, cards, links, focus rings and dark mode all follow it. The choice is saved in this browser. "Reset to default" restores the original blue. Printed/PDF pages are not affected.

v46: UI/UX polish. (1) Phones now have a bottom navigation bar (Home, Payroll, Attendance, Employees, Bills) because the sidebar is hidden on small screens. (2) Pages fade in and scroll to the top when you switch. (3) Friendly "No employees yet" empty states with an Add employee button on Payroll and Attendance. (4) Shortcuts: press / to jump to search, Ctrl+S (Cmd+S) saves. (5) Top-bar settings stay on one tidy row; Home "Cars by client" header fixed; sidebar sub-menu has a guide line; larger tap targets and no iOS zoom on phones.

v53: Bill Calculator > Models has a weight per m2 column (kg), optional, editable in the table.

v54: Bill Calculator has up/down arrows on each size row (المقاس) to move it one place. The order is remembered.

v55: Bill Calculator: the count (العدد) box in each size row now accepts decimals (e.g. 1.5); totals and printed invoices/receipts use them.

v56: Payroll is much faster when you enter a number: formulas no longer re-calculate unused columns (the payroll table renders ~50x faster).

v56: Payroll is much faster when you enter a number: formulas no longer re-calculate unused columns (table render with 60 employees went from ~1.1 s to ~25 ms).

v57: Bill Calculator: "Print font" menu (خط الطباعة) above the print buttons chooses the font for invoices/receipts (remembered; "Other" lets you type any installed font). Receipt: "جم" is written beside the final total and the المجموع label is fully visible (moved to the left of the sum).

v58: Bill Calculator > Models: model names are now editable in the table (duplicates and empty names are refused; the Model box on the Calculator follows a rename). New "Saved clients" card on the same page: add, rename and remove client names, or "Import from saved bills". Saved clients appear as suggestions in the customer (المطلوب من السيد) box. Old saved bills keep the names they were printed with.

v59: Bill Calculator: a "مجموع العدد" row under the العدد column shows the sum of all counts (decimals included) and updates as you type.

v60: Bill Calculator table is about 10% smaller (zoom:0.9 on the table; change that number in index.html to resize).

v61: Bill Calculator table made a further 15% smaller (zoom:0.77).

v62: Bill Calculator: size labels (المقاس column, e.g. 160*220) are 30% larger (1.125rem -> 1.46rem).

v63: Bill Calculator: the top "Reset counts" button is replaced by a red "Clear all (مسح الكل)" button that clears every count (العدد), the model and the price per meter (after a confirmation). Customer, grade and saved bills are not touched.
