// The Burmese words. Left: the English text as it stands in the program. Right: Burmese.
// {0}, {1} stand for a table, a name or an amount; they may change places.
// To correct a word, change only the right side. tests/words.mjs finds anything missing.

/** Fixed words that are saved with an order, so each screen shows them in its own language. */
const STOCK = {
	"No chilli": "ငရုတ်သီးမပါ",
	"Less spicy": "အစပ်လျှော့",
	"Extra spicy": "အစပ်ပို",
	"Less oil": "ဆီလျှော့",
	"No MSG": "အချိုမှုန့်မပါ",
	"Take away": "ပါဆယ်",
	"Changed mind": "စိတ်ပြောင်း",
	"Wrong order": "အော်ဒါမှား",
	"Too slow": "စောင့်ရကြာ",
	"Sold out": "ကုန်ပြီ",
	"cooking": "ချက်နေဆဲ",
	"ready": "ရပြီ",
	"served": "ချပေးပြီး",
	"cancelled": "ပယ်ဖျက်ပြီး",
	"Counter": "ကောင်တာ",
	"someone else": "အခြားသူ",
};

/** Texts of the screens. */
const SCREEN = {
	"Call…": "ခေါ်ရန်…",
	"Call a waiter": "စားပွဲထိုး ခေါ်ရန်",
	"Call the counter": "ကောင်တာ ခေါ်ရန်",
	"Counter called": "ကောင်တာ ခေါ်ထားသည်",
	"Who should come?": "ဘယ်သူ့ကို ခေါ်မလဲ",
	"Called: {0}": "ခေါ်ထားသည် - {0}",
	"Please come to the kitchen": "မီးဖိုချောင်သို့ လာပေးပါ",
	"Please come to the counter": "ကောင်တာသို့ လာပေးပါ",
	"Help needed at table {0}": "စားပွဲ {0} တွင် အကူအညီလို",
	"{0} needs help": "{0} အကူအညီလို",
	"Coming": "လာပြီ",
	"{0} is coming": "{0} လာနေပြီ",
	"All right": "ကောင်းပြီ",
	"Stop": "ရပ်ရန်",
	// Everywhere
	"Tables": "စားပွဲများ",
	"Table {0}": "စားပွဲ {0}",
	"Free": "လွတ်",
	"Sold out": "ကုန်ပြီ",
	"Total": "စုစုပေါင်း",
	"Subtotal": "ဟင်းဖိုး",
	"Discount": "လျှော့ငွေ",
	"Discount {0}%": "လျှော့ငွေ {0}%",
	"Cancel": "ပယ်ဖျက်",
	"Cancel {0}": "{0} ပယ်ဖျက်ရန်",
	"Why?": "အကြောင်းရင်း",
	"Close": "ပိတ်",
	"Order: {0}": "အော်ဒါယူသူ - {0}",
	"Waits {0} min": "စောင့် {0} မိနစ်",
	"All served": "အားလုံးချပြီး",
	"Wants to pay": "ငွေရှင်းမည်",
	"Move table": "စားပွဲပြောင်း",
	"Move table {0} to": "စားပွဲ {0} ကို ပြောင်းရန်",
	"Choosing a table in use joins the two bills.": "လူရှိသောစားပွဲကို ရွေးလျှင် ကျသင့်ငွေ ပေါင်းသွားမည်",
	"Cooking": "ချက်နေဆဲ",
	"Ready": "ရပြီ",
	"Served": "ချပေးပြီး",
	"Tap here to turn on the alert bell": "Alert ဖွင့်ရန်",
	"No connection to the counter. Trying again…": "ကောင်တာနှင့် ချိတ်မရ။ ထပ်ကြိုးစားနေသည်…",
	"No connection to the counter. Please try again.": "ကောင်တာနှင့် ချိတ်မရ။ ထပ်ကြိုးစားရန်",
	"The counter gave a strange answer.": "ကောင်တာမှ အဖြေ မမှန်",

	// Joining
	"Code from the counter screen": "ကောင်တာမျက်နှာပြင်မှ ကုဒ်",
	"Your name (waiters)": "နာမည် (စားပွဲထိုး)",
	"Start": "စတင်ရန်",
	"Counter": "ကောင်တာ",
	"Waiter": "စားပွဲထိုး",
	"Kitchen": "မီးဖိုချောင်",
	"Please write your name.": "နာမည် ရေးရန်",

	// Waiter
	"‹ Tables": "‹ စားပွဲများ",
	"Add food": "ဟင်းထပ်မှာ",
	"Bill {0}": "ကျသင့်ငွေ {0}",
	"Note": "မှတ်ချက်",
	"Something else": "အခြားမှတ်ချက်",
	"This note is for one plate.": "ဤမှတ်ချက်သည် တစ်ပွဲအတွက်သာ",
	"Save note": "မှတ်ချက် သိမ်းရန်",
	"One less": "တစ်ခုလျှော့",
	"One more": "တစ်ခုတိုး",
	"Send {0} · {1}": "{0} ခု ပို့ရန် · {1}",
	"Sending…": "ပို့နေသည်…",
	"Sending… please wait": "ပို့နေသည်… ခဏစောင့်",
	"Not sent yet": "မပို့ရသေး",
	"Sent to the kitchen.": "မီးဖိုချောင်သို့ ပို့ပြီး",
	"No longer on the menu": "မီနူးတွင် မရှိတော့",
	"No food waiting": "ယူရန် ဟင်းမရှိသေး",
	"Food ready: table {0} ›": "ဟင်းရပြီ - စားပွဲ {0} ›",
	"I take it": "ယူမည်",
	"Served by {0}": "ချပေးသူ - {0}",
	"The counter knows": "ကောင်တာ သိပြီး",
	"The counter has not added any tables yet.": "ကောင်တာမှ စားပွဲ မထည့်ရသေး",

	"Save the change": "ပြင်ဆင်ချက် သိမ်းရန်",
	"Cancel the dish": "ဟင်း ပယ်ဖျက်ရန်",
	"The kitchen sees the change.": "ပြင်ဆင်ချက် မီးဖိုချောင်သို့ ရောက်ပြီး",

	// Kitchen
	"Changed": "ပြင်ထားသည်",
	"Cancelled - tap when seen": "ပယ်ဖျက်ပြီး - မြင်လျှင် နှိပ်",
	"{0} min · {1}": "{0} မိနစ် · {1}",
	"All ready": "အားလုံးရပြီ",
	"Sold out…": "ကုန်ပြီ…",
	"Sold out today": "ယနေ့ ကုန်သောဟင်း",
	"Tap a dish to mark it as sold out, or as available again.": "ဟင်းကိုနှိပ်လျှင် ကုန်ပြီ ဖြစ်မည်။ ထပ်နှိပ်လျှင် ပြန်ရမည်",
	"Nothing to cook": "ချက်ရန် မရှိသေး",
	"Waiting for the waiter (tap to take back)": "လာယူရန် စောင့်နေသည် (မှားလျှင် ပြန်နှိပ်)",

	// Counter: tables and payment
	"Menu": "မီနူး",
	"Today": "ယနေ့",
	"Set-up": "ပြင်ဆင်ရန်",
	"Take an order": "အော်ဒါယူရန်",
	"Welcome! First add your tables in Set-up and your dishes in Menu.": "ကြိုဆိုပါသည်။ ပထမဦးစွာ ပြင်ဆင်ရန်တွင် စားပွဲများ၊ မီနူးတွင် ဟင်းများ ထည့်ရန်",
	"Choose a table to see its bill": "ကျသင့်ငွေကြည့်ရန် စားပွဲရွေး",
	"Still cooking: {0}": "ချက်နေဆဲ - {0}",
	"Served: {0}": "ချပေးသူ - {0}",
	"Pay": "ငွေရှင်း",
	"Print bill": "ဘောက်ချာထုတ်",
	"Cash received (optional)": "လက်ခံရငွေ (မရေးလည်းရ)",
	"Still {0} to pay": "{0} လိုသေး",
	"Change: {0}": "ပြန်အမ်းငွေ - {0}",
	"Paid cash": "ငွေသား ရပြီး",
	"Paid by phone": "ဖုန်းဖြင့် ရပြီး",
	"Cash + receipt": "ငွေသား + ဘောက်ချာ",
	"Phone + receipt": "ဖုန်း + ဘောက်ချာ",
	"Table {0} is paid.": "စားပွဲ {0} ငွေရှင်းပြီး",
	"Table {0} has waited {1} min": "စားပွဲ {0} စောင့်နေသည်မှာ {1} မိနစ်",
	"ready, nobody took it": "ရပြီ၊ မည်သူမျှ မယူသေး",
	"still cooking": "ချက်နေဆဲ",
	"Discount for table {0}": "စားပွဲ {0} အတွက် လျှော့ငွေ",
	"The dishes cost {0}.": "ဟင်းဖိုး {0}",
	"Amount, or 12%": "ငွေပမာဏ သို့မဟုတ် 12%",
	"Please write an amount, or a number with %.": "ငွေပမာဏ သို့မဟုတ် % ဖြင့် ရေးရန်",
	"Give": "လျှော့ပေး",
	"Remove the discount": "လျှော့ငွေ ဖယ်ရှား",

	// Receipt
	"Table {0} · No. {1}": "စားပွဲ {0} · အမှတ် {1}",
	"Total {0}": "စုစုပေါင်း {0}",
	"Thank you!": "ကျေးဇူးတင်ပါသည်",

	// Counter: menu
	"Add a dish": "ဟင်းအသစ်ထည့်",
	"Dish": "ဟင်းအမည်",
	"Group, e.g. Noodles": "အမျိုးအစား (ဥပမာ ခေါက်ဆွဲ)",
	"Price": "ဈေးနှုန်း",
	"Please write the price in numbers.": "ဈေးနှုန်းကို ဂဏန်းဖြင့် ရေးရန်",
	"Goes to the kitchen": "မီးဖိုချောင်သို့ ပို့",
	"Not sent to the kitchen": "မီးဖိုချောင်သို့ မပို့",
	"Save": "သိမ်း",
	"Add": "ထည့်",
	"Change": "ပြင်",
	"Change dish": "ဟင်းပြင်ရန်",
	"Available": "ရသည်",
	"Remove from the menu": "မီနူးမှ ဖယ်ရှား",
	"Remove {0} from the menu?": "{0} ကို မီနူးမှ ဖယ်ရှားမလား",
	"Add from Excel or CSV…": "Excel / CSV မှ ထည့်…",
	"Save the menu as a spreadsheet": "မီနူးကို ဇယားဖိုင်ဖြင့် သိမ်း",
	"Columns: Dish, Group, Price, and Kitchen (yes or no).": "ကော်လံများ - Dish, Group, Price, Kitchen (yes / no)",
	"Menu from the spreadsheet": "ဇယားဖိုင်မှ မီနူး",
	"{0} new · {1} changed · {2} the same": "အသစ် {0} · ပြောင်း {1} · မပြောင်း {2}",
	"These rows are left out:": "ဤအတန်းများ မထည့်ပါ -",
	"The menu is saved.": "မီနူး သိမ်းပြီး",
	"Save {0}": "{0} ခု သိမ်း",
	"Nothing to change": "ပြောင်းရန် မရှိ",

	// Counter: today
	"One moment…": "ခဏစောင့်…",
	"Cash": "ငွေသား",
	"Phone": "ဖုန်း",
	"Discounts given": "လျှော့ပေးငွေ",
	"Bills": "ဘောက်ချာ",
	"Paid bills": "ငွေရှင်းပြီးများ",
	"Dishes sold": "ရောင်းရသောဟင်း",
	"Changes": "အပြောင်းအလဲများ",
	"Print": "ထုတ်",
	"Reopen": "ပြန်ဖွင့်",
	"Open the bill of table {0} again?": "စားပွဲ {0} ၏ ဘောက်ချာကို ပြန်ဖွင့်မလား",

	// Counter: reports
	"Reports": "အစီရင်ခံစာ",
	"Month": "လ",
	"Year": "နှစ်",
	"Earlier": "ရှေ့",
	"Later": "နောက်",
	"Month before": "ယခင်လ",
	"Year before": "ယခင်နှစ်",
	"Average bill": "ပျမ်းမျှ ဘောက်ချာ",
	"Takings per day": "နေ့စဉ် ရောင်းရငွေ",
	"Takings per month": "လစဉ် ရောင်းရငွေ",
	"Tables by the hour they sat down": "ဧည့်သည်ရောက်ချိန်အလိုက် စားပွဲအရေအတွက်",
	"Best-selling dishes": "အရောင်းရဆုံးဟင်းများ",
	"Show as a table": "ဇယားဖြင့် ကြည့်",
	"{0} bills": "ဘောက်ချာ {0} စောင်",
	"{0} tables": "စားပွဲ {0} ခု",
	"Nothing was sold in this time.": "ဤကာလတွင် ရောင်းရငွေ မရှိ",
	"Save as a spreadsheet": "ဇယားဖိုင်ဖြင့် သိမ်း",

	// Counter: set-up
	"Waiters": "စားပွဲထိုးများ",
	"Shows tables, orders and ready food.": "စားပွဲ၊ အော်ဒါနှင့် ရပြီးသောဟင်းများ ပြသည်",
	"Shows only what to cook.": "ချက်ရမည့်ဟင်းများသာ ပြသည်",
	"This laptop is not on a network yet.": "ကွန်ပျူတာ Wi-Fi မချိတ်ရသေး",
	"New code": "ကုဒ်အသစ်",
	"Make a new code? {0} must join again.": "ကုဒ်အသစ် လုပ်မလား။ {0} ပြန်ဝင်ရမည်",
	"Table name or number": "စားပွဲအမည် / နံပါတ်",
	"New name": "အမည်အသစ်",
	"Rename": "အမည်ပြောင်း",
	"Remove": "ဖယ်ရှား",
	"Restaurant": "ဆိုင်",
	"Name": "ဆိုင်အမည်",
	"Money sign": "ငွေကြေးသင်္ကေတ",
	"Warn when a table waits longer than (minutes)": "စားပွဲစောင့်ချိန် ဤမိနစ်ကျော်လျှင် သတိပေး",
	"Saved.": "သိမ်းပြီး",
	"Backup": "မိတ္တူသိမ်း",
	"Save a copy on a USB stick at the end of each day.": "နေ့စဉ် ဆိုင်ပိတ်ချိန်တွင် USB ဖြင့် မိတ္တူသိမ်းရန်",
	"Save a backup": "မိတ္တူ သိမ်းမည်",
	"Version": "ဗားရှင်း",
	"This is version {0}.": "လက်ရှိ ဗားရှင်း {0}",
	"Look for an update": "ဗားရှင်းအသစ် ရှာ",
	"Looking…": "ရှာနေသည်…",
	"This is the newest version.": "နောက်ဆုံးဗားရှင်း ဖြစ်သည်",
	"Version {0} is ready.": "ဗားရှင်း {0} ရနိုင်ပြီ",
	"Update after closing. It takes a minute or two, your data is backed up first, and the program restarts by itself.": "ဆိုင်ပိတ်ပြီးမှ ပြောင်းရန်။ တစ်မိနစ်၊ နှစ်မိနစ် ကြာမည်။ မိတ္တူ အရင်သိမ်းပြီး အလိုအလျောက် ပြန်ပွင့်မည်",
	"Update now": "ယခု ပြောင်းမည်",
	"Updating… please do not switch off the laptop.": "ပြောင်းနေသည်… ကွန်ပျူတာ မပိတ်ရန်",
	"Done. Starting the new version…": "ပြီးပြီ။ ဗားရှင်းအသစ် ဖွင့်နေသည်…",
};

/** Messages that come from the laptop. */
const MESSAGES = {
	"This call is for another screen.": "အခြားမျက်နှာပြင်အတွက် ခေါ်ထားခြင်း ဖြစ်သည်",
	"This call is already over.": "ဤခေါ်ဆိုမှု ပြီးသွားပြီ",
	"{0} is already coming.": "{0} လာနေပြီ",
	"Please open the address shown on the counter screen.": "ကောင်တာမျက်နှာပြင်ရှိ လိပ်စာကို ဖွင့်ရန်",
	"This can only be done on the counter laptop.": "ကောင်တာကွန်ပျူတာတွင်သာ လုပ်နိုင်သည်",
	"Please join with the code from the counter.": "ကောင်တာမှ ကုဒ်ဖြင့် ဝင်ရန်",
	"This is for the waiters.": "စားပွဲထိုးများအတွက်သာ",
	"This is for the kitchen.": "မီးဖိုချောင်အတွက်သာ",
	"That code is not right. Please look at the counter screen.": "ကုဒ်မှားနေသည်။ ကောင်တာမျက်နှာပြင်တွင် ပြန်ကြည့်ရန်",
	"Only the kitchen can do this.": "မီးဖိုချောင်မှသာ လုပ်နိုင်သည်",
	"Only a waiter can take the food.": "စားပွဲထိုးသာ ယူနိုင်သည်",
	"Please write your name first.": "နာမည် အရင်ရေးရန်",
	"Please choose between 1 and 240 minutes.": "1 မှ 240 မိနစ်အတွင်း ရွေးရန်",
	"There is no such screen.": "ဤမျက်နှာပြင် မရှိ",
	"This stopped unexpectedly: {0}": "မမျှော်လင့်ဘဲ ရပ်သွားသည် - {0}",
	"Some tables still have an open bill. Please update when all are paid.": "ငွေမရှင်းရသေးသော စားပွဲရှိသေးသည်။ အားလုံးရှင်းပြီးမှ ပြောင်းရန်",
	"The backup could not be made: {0}": "မိတ္တူ သိမ်းမရ - {0}",
	"The backup before the update could not be made: {0}": "မပြောင်းမီ မိတ္တူ သိမ်းမရ - {0}",
	"Please check the discount.": "လျှော့ငွေ ပြန်စစ်ရန်",
	"This bill is already closed.": "ဤဘောက်ချာ ပိတ်ပြီး",
	"The discount is more than the bill.": "လျှော့ငွေက ကျသင့်ငွေထက် များနေသည်",
	"The counter could not save this: {0}": "ကောင်တာတွင် သိမ်းမရ - {0}",
	"Please give the dish a name.": "ဟင်းအမည် ရေးရန်",
	"Please check the price.": "ဈေးနှုန်း ပြန်စစ်ရန်",
	"This dish is no longer on the menu.": "ဤဟင်း မီနူးတွင် မရှိတော့",
	"Please give the table a name or number.": "စားပွဲအမည် သို့မဟုတ် နံပါတ် ရေးရန်",
	"There is already a table called {0}.": "စားပွဲ {0} ရှိပြီးသား",
	"This table still has an open bill.": "ဤစားပွဲ ငွေမရှင်းရသေး",
	"There is nothing to send.": "ပို့ရန် မရှိ",
	"This table no longer exists.": "ဤစားပွဲ မရှိတော့",
	"Please check the quantity.": "အရေအတွက် ပြန်စစ်ရန်",
	"A dish in this order is no longer on the menu.": "အော်ဒါထဲမှ ဟင်းတစ်မျိုး မီနူးတွင် မရှိတော့",
	"{0} is sold out. Nothing was sent; please change the order.": "{0} ကုန်ပြီ။ အော်ဒါ မပို့ရသေး၊ ပြင်ပြီး ပြန်ပို့ရန်",
	"{0} is sold out. There can be no more of it.": "{0} ကုန်ပြီ။ ထပ်တိုး၍ မရ",
	"This dish is no longer in the order.": "ဤဟင်း အော်ဒါထဲတွင် မရှိတော့",
	"{0} already took {1} to table {2}.": "စားပွဲ {2} အတွက် {1} ကို {0} ယူသွားပြီ",
	"{0} for table {1} is already {2}.": "စားပွဲ {1} အတွက် {0} - {2}",
	"{0} is already cancelled.": "{0} ပယ်ဖျက်ပြီးသား",
	"This bill is already paid.": "ဤဘောက်ချာ ငွေရှင်းပြီး",
	"This is already made. Please ask the counter to cancel it.": "ချက်ပြီးသွားပြီ။ ပယ်ဖျက်ရန် ကောင်တာကို ပြောရန်",
	"There are only {0} on the bill now.": "ယခု {0} ခုသာ ရှိသည်",
	"One of these tables has a discount. The counter must remove it before joining.": "စားပွဲတစ်ခုတွင် လျှော့ငွေရှိသည်။ မပေါင်းမီ ကောင်တာမှ ဖယ်ရှားရမည်",
	"Please choose cash or phone payment.": "ငွေသား သို့မဟုတ် ဖုန်း ရွေးရန်",
	"The bill has just changed. The total is now {0}.": "ကျသင့်ငွေ ပြောင်းသွားပြီ။ ယခု စုစုပေါင်း {0}",
	"This bill is not a paid bill.": "ဤဘောက်ချာ ငွေမရှင်းရသေး",
	"Table {0} is in use. Move its bill first, then try again.": "စားပွဲ {0} တွင် လူရှိသည်။ ထိုစားပွဲကို အရင်ပြောင်းပြီးမှ ထပ်ကြိုးစားရန်",
	"Please choose a month or a year.": "လ သို့မဟုတ် နှစ် ရွေးရန်",
	"This file is too long to be a menu.": "ဤဖိုင် ရှည်လွန်းသည်၊ မီနူး မဟုတ်နိုင်",
	"Row {0}: no dish name": "အတန်း {0} - ဟင်းအမည် မပါ",
	"Row {0}: {1}, price \"{2}\" is not clear": "အတန်း {0} - {1}၊ ဈေးနှုန်း \"{2}\" မရှင်းလင်း",
	"Row {0}: {1} is in the file twice": "အတန်း {0} - {1} နှစ်ခါပါနေသည်",
	"There are no dishes in this file.": "ဤဖိုင်တွင် ဟင်းမပါ",
	"The file could not be made: {0}": "ဖိုင် လုပ်မရ - {0}",
	"This spreadsheet cannot be read: {0}": "ဤဇယားဖိုင် ဖတ်မရ - {0}",
	"This spreadsheet is empty.": "ဤဇယားဖိုင် အလွတ်ဖြစ်နေသည်",
	"The letters in this CSV file cannot be read. Please save it as Excel (.xlsx) instead.": "ဤ CSV ဖိုင်၏ စာလုံးများ ဖတ်မရ။ Excel (.xlsx) ဖြင့် သိမ်းရန်",
	"This CSV file cannot be read: {0}": "ဤ CSV ဖိုင် ဖတ်မရ - {0}",
	"Please use the columns Dish, Group and Price.": "ကော်လံ Dish, Group, Price သုံးရန်",
	"There is no ready-made version for this kind of computer.": "ဤကွန်ပျူတာအတွက် ဗားရှင်း မရှိသေး",
	"The update could not be reached. Is there internet? ({0})": "ဗားရှင်းအသစ် ရှာမရ။ အင်တာနက် ရှိမရှိ စစ်ရန် ({0})",
	"The update page gave a strange answer.": "ဗားရှင်းစာမျက်နှာမှ အဖြေ မမှန်",
	"This is already the newest version.": "နောက်ဆုံးဗားရှင်း ဖြစ်ပြီးသား",
	"Version {0} is not ready yet: {1} is missing.": "ဗားရှင်း {0} အဆင်သင့်မဖြစ်သေး - {1} မရှိ",
	"The download is damaged. Nothing was changed; please try again.": "ဒေါင်းလုဒ် ပျက်နေသည်။ ဘာမျှ မပြောင်းရသေး၊ ထပ်ကြိုးစားရန်",
	"The new version could not be put in the program's folder: {0}": "ဗားရှင်းအသစ်ကို ဖိုင်တွဲထဲ ထည့်မရ - {0}",
	"The new version does not run on this computer. Nothing was changed.": "ဗားရှင်းအသစ် ဤကွန်ပျူတာတွင် မပွင့်။ ဘာမျှ မပြောင်းရသေး",

	// The list of changes in Today
	"Discount removed, table {0}": "လျှော့ငွေ ဖယ်ရှား၊ စားပွဲ {0}",
	"Discount of {0}%, table {1}": "လျှော့ငွေ {0}%၊ စားပွဲ {1}",
	"Discount of {0}, table {1}": "လျှော့ငွေ {0}၊ စားပွဲ {1}",
	"Price of {0}: {1} to {2}": "{0} ဈေးနှုန်း - {1} မှ {2}",
	"Cancelled {0} x {1}, table {2} ({3})": "ပယ်ဖျက် {0} x {1}၊ စားပွဲ {2} ({3})",
	"Cancelled {0} x {1}, table {2}": "ပယ်ဖျက် {0} x {1}၊ စားပွဲ {2}",
	"Changed {0}, table {1}: {2} to {3}": "ပြင် {0}၊ စားပွဲ {1} - {2} မှ {3}",
	"Moved table {0} to table {1}": "စားပွဲ {0} မှ စားပွဲ {1} သို့ ပြောင်း",
	"Reopened paid bill {0}, table {1}, {2}": "ဘောက်ချာ {0} ပြန်ဖွင့်၊ စားပွဲ {1}၊ {2}",
};

const burmese = (localStorage.getItem("language") || navigator.language || "").startsWith("my");
document.documentElement.lang = burmese ? "my" : "en";

const fill = (text, values) => text.replace(/\{(\d)\}/g, (_, n) => values[n]);

/** A text of the screen in the language of this device. */
const tr = (text, ...values) => fill(burmese && SCREEN[text] || text, values);

/** A fixed word saved with an order; anything a person typed stays as it is. */
const stock = (word) => burmese && Object.hasOwn(STOCK, word) ? STOCK[word] : word;
const noteText = (note) => note.split(", ").map(stock).join(", ");

const patterns = Object.entries(MESSAGES).map(([english, words]) => [new RegExp("^"
	+ english.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\{\d\}/g, "(.+?)") + "$", "s"), words]);

/** A message from the laptop in the language of this device. */
function said(text) {
	if (!burmese) return text;
	for (const [pattern, words] of patterns) {
		const found = pattern.exec(text);
		if (found) return fill(words, found.slice(1).map(stock));
	}
	return text;
}

function changeLanguage() {
	localStorage.setItem("language", burmese ? "en" : "my");
	location.reload();
}

for (const el of document.querySelectorAll("[data-tr]")) el.textContent = tr(el.dataset.tr);
