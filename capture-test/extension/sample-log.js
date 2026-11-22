// A hand-written, made-up log in the exact shape the extension stores, for
// trying the Note test without your own data and for the Node tests.
// About 25 minutes, three interleaved tasks:
//   job     - applying for a job at "Northwind Labs"
//   laptop  - comparing two laptops across two shops
//   expense - filing an expense report for a trip
// SAMPLE_TASKS[i] is the task of SAMPLE_EVENTS[i] (null for lines that belong
// to no task, such as a tab flicked past or leaving Chrome).

export const SAMPLE_BASE = Date.UTC(2026, 10, 20, 14, 0, 0); // fixed, so tests are deterministic

const TABS = {
  job: { id: 1843201101, title: 'Senior Product Designer - Northwind Labs', url: 'careers.northwindlabs.com/jobs/4417' },
  shopA: { id: 1843201102, title: 'laptop 14 inch - Best Buy', url: 'www.bestbuy.com/site/searchpage.jsp' },
  shopB: { id: 1843201103, title: 'Dell XPS 14 Laptop | B&H Photo', url: 'www.bhphotovideo.com/c/product/1830001-REG/dell_xps_14.html' },
  mail: { id: 1843201104, title: 'Inbox (3) - sam.rivera@example.com - Gmail', url: 'mail.google.com/mail/u/0/' },
  doc: { id: 1843201105, title: 'Cover letter - Northwind - Google Docs', url: 'docs.google.com/document/d/1x2Yz/edit' },
  exp: { id: 1843201106, title: 'New expense report - Contoso Expenses', url: 'expenses.contoso.com/reports/new' },
  openbox: { id: 1843201107, title: '', url: 'www.bestbuy.com/site/lenovo-thinkpad-x1-carbon-gen-13/6612345.p' },
};

const events = [];
const tasks = [];

/** at: "m:ss" or "m:ss.s" from the base. Changes to title/url stick to the tab. */
function line(at, tabKey, kind, text, task, change) {
  const [m, s] = at.split(':');
  const t = SAMPLE_BASE + Math.round((Number(m) * 60 + Number(s)) * 1000);
  let tab = null;
  if (tabKey) {
    tab = TABS[tabKey];
    if (change) Object.assign(tab, change);
  }
  events.push({
    id: `sample-${events.length + 1}`,
    t,
    tabId: tab ? tab.id : null,
    title: tab && kind !== 'nav' ? tab.title : '',
    url: tab ? tab.url : '',
    kind,
    text,
    frame: '',
  });
  tasks.push(task);
}

const SW = 'switched to this tab';
const J = 'job';
const L = 'laptop';
const E = 'expense';

// --- job: read the posting and start the form
line('0:00', 'job', 'tab', SW, J);
line('0:01.5', 'job', 'page', 'read page: about 820 words, 0 form fields, headings: Senior Product Designer | About Northwind Labs | What you will do | Apply', J);
line('0:20', 'job', 'selected', 'selected "5+ years designing B2B products"', J);
line('0:33', 'job', 'click', 'clicked button: Show full description', J);
line('0:41', 'job', 'click', 'clicked link: Apply for this job', J);
line('0:42', 'job', 'nav', 'went to careers.northwindlabs.com/jobs/4417/apply', J, { url: 'careers.northwindlabs.com/jobs/4417/apply' });
line('0:44', 'job', 'page', 'read page: about 240 words, 11 form fields, headings: Apply: Senior Product Designer | Your details | Questions', J, { title: 'Apply - Senior Product Designer - Northwind Labs' });
line('0:58', 'job', 'typed', 'typed "Sam Rivera" into textbox: Full name', J);
line('1:09', 'job', 'typed', 'typed "sam.rivera@example.com" into textbox: Email', J);
line('1:15', 'job', 'chose', 'chose "Yes" in combobox: Are you authorized to work in the US?', J);
line('1:24', 'job', 'chose', 'picked radio: Hybrid', J);
// a shop tab reloads in the background
line('1:29', 'shopA', 'nav', 'went to www.bestbuy.com/site/searchpage.jsp', L);
line('1:31', 'shopA', 'page', 'read page: about 1900 words, 14 form fields, headings: Results for "laptop 14 inch" | Filters', L);
// copy a paragraph from the cover letter draft, paste it into the form
line('1:38', 'doc', 'tab', SW, J);
line('1:52', 'doc', 'copied', 'copied "I have spent six years designing tools for operations teams, most recently at Halcyon, where I led the redesign of the scheduling product."', J);
line('1:57', 'job', 'tab', SW, J);
line('2:03', 'job', 'pasted', 'pasted "I have spent six years designing tools for operations teams, most recently at Halcyon, where I led the redesign of the scheduling product." into textbox: Cover letter', J);
line('2:30', 'job', 'typed', 'typed "samrivera.design" into textbox: Portfolio URL', J);
line('2:36', 'job', 'chose', 'chose "LinkedIn" in combobox: How did you hear about us?', J);
// flick past Gmail on the way to the shop
line('2:41', 'mail', 'tab', SW, null);
line('2:42.5', 'shopA', 'tab', SW, L);

// --- laptop: search and look at the first one
line('2:58', 'shopA', 'enter', 'pressed Enter in searchbox: Search Best Buy with "14 inch laptop 32GB"', L);
line('2:59', 'shopA', 'nav', 'went to www.bestbuy.com/site/searchpage.jsp', L);
line('3:01', 'shopA', 'page', 'read page: about 2100 words, 14 form fields, headings: Results for "14 inch laptop 32GB" | Filters', L, { title: '14 inch laptop 32GB - Best Buy' });
line('3:12', 'shopA', 'chose', 'ticked checkbox: 32 gigabytes', L);
line('3:20', 'shopA', 'chose', 'chose "Price: Low to High" in combobox: Sort by', L);
line('3:34', 'shopA', 'click', 'clicked link: Lenovo ThinkPad X1 Carbon Gen 13 14" Laptop', L);
line('3:35', 'shopA', 'nav', 'went to www.bestbuy.com/site/lenovo-thinkpad-x1-carbon-gen-13/6612345.p', L, { url: 'www.bestbuy.com/site/lenovo-thinkpad-x1-carbon-gen-13/6612345.p' });
line('3:37', 'shopA', 'page', 'read page: about 1800 words, 3 form fields, headings: Lenovo - ThinkPad X1 Carbon Gen 13 14" | Specifications | Reviews', L, { title: 'Lenovo ThinkPad X1 Carbon Gen 13 - Best Buy' });
line('3:52', 'shopA', 'selected', 'selected "Battery life: up to 15 hours"', L);
line('4:05', 'shopA', 'copied', 'copied "$1,649.99"', L);

// --- laptop: the other shop
line('4:12', 'shopB', 'tab', SW, L);
line('4:14', 'shopB', 'page', 'read page: about 1500 words, 4 form fields, headings: Dell XPS 14 Laptop | Key features | Specs', L);
line('4:30', 'shopB', 'chose', 'chose "32GB RAM / 1TB SSD" in combobox: Configuration', L);
line('4:41', 'shopB', 'selected', 'selected "$1,799.00"', L);
line('4:55', 'shopB', 'selected', 'selected "Battery life up to 13 hours"', L);

// --- job: next page of the form; the answer is logged as the tab is left
line('5:10', 'job', 'tab', SW, J);
line('5:13', 'job', 'click', 'clicked button: Next', J);
line('5:14', 'job', 'nav', 'went to careers.northwindlabs.com/jobs/4417/apply/questions', J, { url: 'careers.northwindlabs.com/jobs/4417/apply/questions' });
line('5:16', 'job', 'page', 'read page: about 180 words, 4 form fields, headings: Questions | Why Northwind?', J);
line('5:40', 'job', 'chose', 'chose "2 weeks" in combobox: Notice period', J);

// --- expense: start the report (the late typed line belongs to the job)
line('5:44', 'exp', 'tab', SW, E);
line('5:44.4', 'job', 'typed', 'typed "I want to design tools people use every day at work, and I already rely on Northwind\'s scheduling product." into textbox: Why Northwind?', J);
line('5:46', 'exp', 'page', 'read page: about 300 words, 8 form fields, headings: New expense report | Line items', E);
line('5:58', 'exp', 'typed', 'typed "Berlin client visit, Nov 12-14" into textbox: Report name', E);
line('6:06', 'exp', 'chose', 'chose "Travel" in combobox: Category', E);
line('6:20', 'exp', 'click', 'clicked button: Add line item', E);
line('6:31', 'exp', 'chose', 'attached 1 file(s) to button: Upload receipt', E);

// --- expense: find the taxi receipt in Gmail, copy the amount
line('6:45', 'mail', 'tab', SW, E);
line('6:58', 'mail', 'enter', 'pressed Enter in combobox: Search mail with "uber receipt berlin"', E);
line('7:00', 'mail', 'nav', 'went to mail.google.com/mail/u/0/#search/uber+receipt+berlin', E, { url: 'mail.google.com/mail/u/0/#search/uber+receipt+berlin' });
line('7:02', 'mail', 'page', 'read page: about 600 words, 2 form fields, headings: Search results', E, { title: 'Search results - sam.rivera@example.com - Gmail' });
line('7:10', 'mail', 'click', 'clicked link: Your Tuesday evening trip with Uber', E);
line('7:12', 'mail', 'page', 'read page: about 350 words, 0 form fields, headings: Thanks for riding, Sam | Total EUR 23.40', E, { title: 'Your Tuesday evening trip with Uber - Gmail' });
line('7:20', 'mail', 'selected', 'selected "EUR 23.40"', E);
line('7:21', 'mail', 'copied', 'copied "23.40"', E);
line('7:27', 'exp', 'tab', SW, E);
line('7:31', 'exp', 'pasted', 'pasted "23.40" into textbox: Amount', E);
line('7:40', 'exp', 'typed', 'typed "Taxi, airport to client office" into textbox: Description', E);
line('7:48', 'exp', 'chose', 'chose "EUR" in combobox: Currency', E);
line('7:52', null, 'focus', 'left Chrome (another app in front)', null);
// while away, the shop tab reloads in the background
line('9:29', 'shopA', 'nav', 'went to www.bestbuy.com/site/lenovo-thinkpad-x1-carbon-gen-13/6612345.p', L);
line('9:31', 'shopA', 'page', 'read page: about 1800 words, 3 form fields, headings: Lenovo - ThinkPad X1 Carbon Gen 13 14" | Specifications | Reviews', L);
line('11:40', null, 'focus', 'came back to Chrome', null);
line('11:44', 'exp', 'click', 'clicked button: Save draft', E);
line('11:46', 'exp', 'page', 'read page: about 320 words, 8 form fields, headings: Draft saved | Berlin client visit, Nov 12-14 | Line items', E);
line('11:55', 'exp', 'selected', 'selected "Total: EUR 23.40"', E);

// --- laptop: compare at the first shop, check weight at the second
line('12:05', 'shopA', 'tab', SW, L);
line('12:15', 'shopA', 'click', 'clicked button: Compare', L);
line('12:16', 'shopA', 'nav', 'went to www.bestbuy.com/site/compare', L, { url: 'www.bestbuy.com/site/compare' });
line('12:18', 'shopA', 'page', 'read page: about 900 words, 0 form fields, headings: Compare products', L, { title: 'Compare - Best Buy' });
line('12:40', 'shopA', 'selected', 'selected "Weight 2.4 pounds"', L);
line('12:55', 'shopA', 'click', 'clicked button: Remove HP Spectre x360 14', L);
line('13:10', 'shopB', 'tab', SW, L);
line('13:25', 'shopB', 'click', 'clicked tab: Specs', L);
line('13:38', 'shopB', 'selected', 'selected "Weight 3.0 lb"', L);
line('13:50', 'shopB', 'click', 'clicked button: Add to wish list', L);

// --- job: upload the resume and submit
line('14:05', 'job', 'tab', SW, J);
line('14:10', 'job', 'click', 'clicked button: Back to your details', J);
line('14:18', 'job', 'chose', 'attached 1 file(s) to button: Upload resume', J);
line('14:30', 'job', 'chose', 'ticked checkbox: I agree to the privacy notice', J);
line('14:41', 'job', 'click', 'clicked button: Submit application', J);
line('14:41.3', 'job', 'submitted', 'submitted form: application (11 fields)', J);
line('14:42', 'job', 'nav', 'went to careers.northwindlabs.com/jobs/4417/thanks', J, { url: 'careers.northwindlabs.com/jobs/4417/thanks' });
line('14:44', 'job', 'page', 'read page: about 90 words, 0 form fields, headings: Thanks for applying, Sam | What happens next', J, { title: 'Thanks for applying - Northwind Labs' });
line('14:58', 'job', 'selected', 'selected "We review every application within 5 working days"', J);

// --- laptop: an open-box deal, opened in a background tab, then read
line('15:50', 'shopA', 'tab', SW, L);
line('15:52', 'shopA', 'click', 'clicked link: Back to product', L);
line('15:53', 'shopA', 'nav', 'went to www.bestbuy.com/site/lenovo-thinkpad-x1-carbon-gen-13/6612345.p', L, { url: 'www.bestbuy.com/site/lenovo-thinkpad-x1-carbon-gen-13/6612345.p' });
line('15:55', 'shopA', 'page', 'read page: about 1800 words, 3 form fields, headings: Lenovo - ThinkPad X1 Carbon Gen 13 14" | Specifications | Reviews', L, { title: 'Lenovo ThinkPad X1 Carbon Gen 13 - Best Buy' });
line('15:58', 'shopA', 'click', 'clicked link: Open-Box: Lenovo ThinkPad X1 Carbon Gen 13', L);
line('15:58.5', 'openbox', 'tab', 'opened a new tab from tab 1843201102', L);
line('15:58.8', 'openbox', 'nav', 'went to www.bestbuy.com/site/lenovo-thinkpad-x1-carbon-gen-13/6612345.p', L);
line('16:01', 'openbox', 'page', 'read page: about 700 words, 2 form fields, headings: Open-Box Lenovo ThinkPad X1 Carbon Gen 13 | Condition', L, { title: 'Open-Box Lenovo ThinkPad X1 Carbon Gen 13 - Best Buy' });
line('16:12', 'shopA', 'selected', 'selected "Free returns within 15 days"', L);
line('16:20', 'openbox', 'tab', SW, L);
// read for a while with no clicks: this line waits for the next burst
line('16:55', 'openbox', 'selected', 'selected "Excellent condition, $1,399.99"', L);
line('17:05', 'openbox', 'copied', 'copied "$1,399.99"', L);
line('17:12', 'openbox', 'click', 'clicked button: Check stores near you', L);

// --- expense: last line item and submit
line('17:40', 'exp', 'tab', SW, E);
line('17:44', 'exp', 'click', 'clicked button: Add line item', E);
line('17:52', 'exp', 'typed', 'typed "Client dinner, 3 people" into textbox: Description', E);
line('18:01', 'exp', 'chose', 'chose "Meals" in combobox: Category', E);
line('18:06', 'exp', 'typed', 'typed "96.50" into textbox: Amount', E);
line('18:12', 'exp', 'click', 'clicked button: Submit report', E);
line('18:12.2', 'exp', 'submitted', 'submitted form: expense-report (8 fields)', E);
line('18:14', 'exp', 'nav', 'went to expenses.contoso.com/reports/8841', E, { url: 'expenses.contoso.com/reports/8841' });
line('18:16', 'exp', 'page', 'read page: about 260 words, 0 form fields, headings: Report submitted | Berlin client visit, Nov 12-14', E, { title: 'Report 8841 - Contoso Expenses' });
line('18:30', 'exp', 'selected', 'selected "Status: Submitted for approval"', E);

// --- job: the confirmation email (Gmail again, a different task)
line('19:10', 'mail', 'tab', SW, J);
line('19:14', 'mail', 'click', 'clicked link: Inbox', J);
line('19:15', 'mail', 'nav', 'went to mail.google.com/mail/u/0/#inbox', J, { url: 'mail.google.com/mail/u/0/#inbox', title: 'Inbox (4) - sam.rivera@example.com - Gmail' });
line('19:20', 'mail', 'click', 'clicked link: Application received - Northwind Labs', J);
line('19:22', 'mail', 'page', 'read page: about 200 words, 0 form fields, headings: Application received', J, { title: 'Application received - Northwind Labs - Gmail' });
line('19:35', 'mail', 'selected', 'selected "interview slots next week"', J);
line('19:50', 'mail', 'click', 'clicked button: Star', J);
line('20:02', 'mail', 'click', 'clicked button: Add to Calendar', J);

// --- laptop: decide, after a break away from Chrome
line('20:20', 'shopB', 'tab', SW, L);
line('20:31', 'shopB', 'selected', 'selected "In stock: ships tomorrow"', L);
line('20:45', null, 'focus', 'left Chrome (another app in front)', null);
line('23:50', null, 'focus', 'came back to Chrome', null);
line('23:55', 'shopB', 'click', 'clicked button: Add to cart', L);
line('23:56', 'shopB', 'nav', 'went to www.bhphotovideo.com/find/cart.jsp', L, { url: 'www.bhphotovideo.com/find/cart.jsp' });
line('23:58', 'shopB', 'page', 'read page: about 400 words, 3 form fields, headings: Your cart | Dell XPS 14', L, { title: 'Cart | B&H Photo' });
line('24:06', 'shopB', 'chose', 'chose "1" in combobox: Quantity', L);
line('24:12', 'shopB', 'click', 'clicked button: Apply coupon', L);
// a last look at the first shop with no clicks: dropped as a thin burst at the end
line('24:50', 'shopA', 'tab', SW, L);
line('24:52', 'shopA', 'page', 'read page: about 900 words, 0 form fields, headings: Compare products', L);

export const SAMPLE_EVENTS = Object.freeze(events.map((e) => Object.freeze(e)));
export const SAMPLE_TASKS = Object.freeze(tasks);
/** Task by event id, for convenience. */
export const SAMPLE_TASK_OF = Object.freeze(Object.fromEntries(events.map((e, i) => [e.id, tasks[i]])));
