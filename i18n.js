/* Costra — the language layer.

   One dictionary, two languages. Arabic is what every screen was written in and
   stays the default; English is a translation of the same keys.

   t('key')          the current language's text for a key, {name} filled from the
                     second argument.
   applyLang()       sets <html lang dir> and translates whatever is on screen that
                     has not been keyed yet (the DOM pass below), so a screen that
                     has not been converted to t() is still readable in English.
   setLang('en')     remembers the choice for this user and redraws.
   Lnum / Lmoney / Ldate / Ltime   numbers and dates in the reader's language.

   Arabic keeps the digits it has always used (1,234.56). AR_DIGITS is the one
   switch that changes that, for the day he wants ١٬٢٣٤٫٥٦ instead.
*/
(function (global) {
  'use strict';

  var AR_DIGITS = false;                 // Arabic-Indic digits in the Arabic UI

  /* key: [Arabic, English] */
  var D = {
    'app.title': ['Costra — نظام تكاليف المطاعم', 'Costra — Restaurant costing'],
    'app.costing': ['نظام تكاليف المطاعم', 'Restaurant costing system'],

    /* ---- shell: header, filters, drawer ---- */
    'shell.menu': ['القائمة', 'Menu'],
    'shell.print': ['طباعة / PDF', 'Print / PDF'],
    'shell.printShort': ['طباعة', 'Print'],
    'shell.lock': ['قفل البرنامج', 'Lock the app'],
    'shell.lockShort': ['قفل', 'Lock'],
    'shell.switchUser': ['تبديل المستخدم', 'Switch user'],
    'shell.company': ['الشركة', 'Company'],
    'shell.branch': ['الفرع', 'Branch'],
    'shell.year': ['السنة', 'Year'],
    'shell.month': ['الشهر', 'Month'],
    'shell.readOnly': ['أنت داخل بمستخدم «مشاهدة فقط» — الإضافة والتعديل والحذف متوقفة.',
      'You are signed in as “view only” — adding, editing and deleting are off.'],
    'shell.language': ['اللغة', 'Language'],
    'shell.arabic': ['عربي', 'Arabic'],
    'shell.english': ['إنجليزي', 'English'],

    'shell.allCompanies': ['كل الشركات', 'All companies'],
    'shell.allBranches': ['كل الفروع', 'All branches'],
    'shell.allYears': ['كل السنوات', 'All years'],
    'shell.allMonths': ['كل الشهور', 'All months'],
    'shell.scopeLocked': ['نطاق مدير الفرع ثابت', 'A branch manager’s scope is fixed'],
    'shell.pageNotAllowed': ['الشاشة دي مش متاحة لصلاحياتك', 'This screen is not open to your permissions'],
    'shell.viewOnly': ['صلاحية العرض فقط — التعديل متوقف', 'View only — editing is off'],
    'device.install': ['ثبّت على الجهاز', 'Install on this device'],
    'device.this': ['الجهاز ده:', 'This device:'],
    'device.change': ['تغيير', 'Change'],
    'device.changeType': ['تغيير نوع الجهاز', 'Change the device type'],
    'device.branchOf': ['فرع الجهاز:', 'Device branch:'],
    'device.changeBranch': ['تغيير فرع الجهاز', 'Change the device branch'],
    'device.needSettingsType': ['تغيير نوع الجهاز محتاج صلاحية الإعدادات', 'Changing the device type needs the settings permission'],
    'device.needSettingsBranch': ['تغيير فرع الجهاز محتاج صلاحية الإعدادات', 'Changing the device branch needs the settings permission'],

    /* ---- first run: what is this device ---- */
    'setup.aria': ['إعداد الجهاز', 'Device setup'],
    'setup.title': ['الجهاز ده هيشتغل إيه؟', 'What will this device run?'],
    'setup.sub': ['اختيار واحد بس، وتقدر تغيّره بعدين من الإعدادات.', 'One choice only — you can change it later in settings.'],
    'setup.cashier': ['كاشير', 'Cashier'],
    'setup.cashierDesc': ['شاشة الكاشير بالـ PIN، ومفيش حاجة تانية', 'The till screen with a PIN, nothing else'],
    'setup.backoffice': ['باك أوفيس', 'Back office'],
    'setup.backofficeDesc': ['الدخول والحسابات والتقارير والإعدادات', 'Sign-in, accounts, reports and settings'],
    'setup.pickCompany': ['الجهاز ده تابع لأنهي شركة؟', 'Which company does this device belong to?'],
    'setup.pickCompanySub': ['الفرع اللي جاي في الخطوة اللي بعدها هيبقى هو فرع الجهاز، ومش هيتغيّر من الكاشير.',
      'The branch in the next step becomes this device’s branch, and the till cannot change it.'],
    'setup.noBranches': ['مفيش فروع', 'No branches'],
    'setup.noCompanies': ['مفيش شركات', 'No companies'],
    'setup.pickBranch': ['{company} — أنهي فرع؟', '{company} — which branch?'],
    'setup.pickBranchSub': ['الشاشة دي هتفتح على الفرع ده على طول.', 'This screen opens on that branch from now on.'],
    'setup.back': ['رجوع', 'Back'],
    'install.done': ['اتثبّت على الجهاز', 'Installed on this device'],
    'install.ios': ['من سفاري: زر المشاركة تحت، ثم «إضافة إلى الشاشة الرئيسية»',
      'In Safari: the share button below, then “Add to Home Screen”'],
    'install.browser': ['التثبيت بيظهر من قائمة المتصفح: «تثبيت التطبيق»', 'Install appears in the browser menu: “Install app”'],
    'install.fileHint': ['في نسخة الملف: أضف الصفحة للشاشة الرئيسية كاختصار فقط',
      'File version: add the page to your home screen as a shortcut only'],
    'install.hostedHint': ['لو النسخة متثبتة، هتلاقي زر التثبيت في قائمة المتصفح',
      'On the hosted version the install button is in the browser menu'],
    'drive.unavailable': ['الرفع على Drive يشتغل بعد نشر النسخة المستضافة وربط حساب جوجل',
      'Drive upload works once the hosted version is published and a Google account is linked'],

    /* ---- the chooser (first screen) ---- */
    'splash.tagline': ['نظام تكاليف المطاعم', 'Restaurant costing system'],
    'splash.footActive': ['النسخة مفعّلة على هذا الجهاز. البيانات محفوظة على المتصفح، والصلاحيات والقفل للعرض.',
      'This version is activated on this device. The data stays in this browser, and permissions and the lock are for show.'],
    'splash.footServer': ['بياناتك محفوظة على السيرفر، والصلاحيات مطبّقة هناك، وكل تعديل بيتسجل في سجل الحركة.',
      'Your data lives on the server, permissions are enforced there, and every change is written to the activity log.'],
    'splash.signInAs': ['الدخول باسم', 'Sign in as'],
    'splash.pin': ['رمز الدخول (PIN)', 'PIN'],
    'splash.founderNote': ['أنت المؤسس: كل الوحدات متاحة، ولوحة المؤسس من الكارت اللي تحت.',
      'You are the founder: every module is open, and the founder panel is the card below.'],
    'splash.permNote': ['بتشوف الوحدات المصرّح بيها لدورك بس.', 'You see only the modules your role allows.'],
    'splash.noModules': ['مفيش وحدات متاحة للمستخدم ده. راجع صلاحياته في لوحة المؤسس.',
      'No modules are open to this user. Check their permissions in the founder panel.'],

    /* ---- modules ---- */
    'mod.pos.name': ['الكاشير', 'Cashier'],
    'mod.pos.desc': ['شاشة بيع ونقاط البيع', 'Till and point of sale'],
    'mod.hr.name': ['الموظفين', 'Staff'],
    'mod.hr.desc': ['الموظفون والرواتب والحضور', 'Employees, payroll and attendance'],
    'mod.accounts.name': ['الحسابات', 'Accounts'],
    'mod.accounts.desc': ['شجرة الحسابات والقيود', 'Chart of accounts and entries'],
    'mod.costing.name': ['التكاليف', 'Costing'],
    'mod.costing.desc': ['الأصناف والوصفات والتكلفة', 'Items, recipes and cost'],
    'mod.inventory.name': ['المخازن والمشتريات', 'Stores & purchasing'],
    'mod.inventory.desc': ['المخازن والمشتريات والمخزون', 'Stores, purchasing and stock'],
    'mod.var.name': ['الانحرافات', 'Variance'],
    'mod.var.desc': ['إجراءات الفتح والتقفيل', 'Opening and closing checks'],
    'mod.reports.name': ['التقارير', 'Reports'],
    'mod.reports.desc': ['المبيعات والتقفيل', 'Sales and period close'],
    'mod.founder.name': ['لوحة المؤسس', 'Founder panel'],
    'mod.founder.desc': ['الشركات والصلاحيات والتراخيص', 'Companies, permissions and licences'],
    'mod.founder.pill': ['المؤسس', 'Founder'],

    /* ---- roles and permission levels ---- */
    'role.admin': ['مدير النظام', 'System admin'],
    'role.accountant': ['محاسب', 'Accountant'],
    'role.branch': ['مدير فرع', 'Branch manager'],
    'role.viewer': ['مشاهدة فقط', 'View only'],
    'perm.none': ['ممنوع', 'None'],
    'perm.view': ['عرض', 'View'],
    'perm.edit': ['تعديل', 'Edit'],

    /* ---- drawer ---- */
    'drawer.dashboard': ['لوحة المؤشرات', 'Dashboard'],
    'drawer.costing': ['التكاليف', 'Costing'],
    'drawer.money': ['المالية', 'Finance'],
    'drawer.sales': ['المبيعات', 'Sales'],
    'drawer.till': ['الكاشير', 'Cashier'],
    'drawer.salesImport': ['استيراد مبيعات', 'Sales import'],
    'drawer.salesReports': ['تقارير المبيعات', 'Sales reports'],
    'drawer.stock': ['المخزون', 'Stock'],
    'drawer.stockMoves': ['حركات المخزون', 'Stock movements'],
    'drawer.purchases': ['المشتريات', 'Purchases'],
    'drawer.warehouses': ['المخازن', 'Warehouses'],
    'drawer.items': ['الأصناف والوصفات', 'Items & recipes'],
    'drawer.materials': ['المواد الخام', 'Raw materials'],
    'drawer.production': ['التصنيع', 'Production'],
    'drawer.variance': ['الانحرافات', 'Variance'],
    'drawer.checklists': ['إجراءات التشغيل', 'Checklists'],
    'drawer.accounts': ['الحسابات', 'Accounts'],
    'drawer.taxes': ['الضرائب', 'Taxes'],
    'drawer.close': ['تقفيل الفترة', 'Period close'],
    'drawer.reports': ['التقارير', 'Reports'],
    'drawer.settings': ['الإعدادات', 'Settings'],
    'drawer.users': ['المستخدمون', 'Users'],
    'drawer.roles': ['الأدوار والصلاحيات', 'Roles & permissions'],
    'drawer.customers': ['العملاء', 'Customers'],
    'drawer.staff': ['الموظفون', 'Employees'],
    'drawer.attendance': ['الحضور', 'Attendance'],
    'drawer.founder': ['لوحة المؤسس', 'Founder panel'],
    'drawer.me': ['حسابي', 'My account'],
    'drawer.profile': ['ملفي', 'My profile'],
    'drawer.notifications': ['الإشعارات', 'Notifications'],
    'drawer.tools': ['الأدوات', 'Tools'],
    'drawer.signOut': ['تسجيل خروج', 'Sign out'],

    /* ---- sign in ---- */
    'login.email': ['البريد الإلكتروني أو اسم المستخدم', 'Email or username'],
    'login.password': ['كلمة المرور', 'Password'],
    'login.remember': ['احتفظ بتسجيلي على هذا الجهاز', 'Keep me signed in on this device'],
    'login.signIn': ['دخول', 'Sign in'],
    'login.waking': ['بيجهز السيرفر… لحظات', 'Waking the server… one moment'],
    'login.version': ['إصدار', 'Version'],
    'login.expired': ['انتهت الجلسة، سجّل الدخول من جديد', 'Your session ended — sign in again'],
    'login.failed': ['تعذر الدخول — جرّب تاني', 'Could not sign in — try again'],
    'login.language': ['English', 'عربي'],

    /* ---- the till (pos.js) ---- */
    'till.home': ['الرئيسية', 'Home'],
    'till.orders': ['الطلبات', 'Orders'],
    'till.floor': ['الصالة', 'Floor'],
    'till.kitchen': ['المطبخ', 'Kitchen'],
    'till.shift': ['الوردية', 'Shift'],
    'till.cashierSuffix': ['· كاشير', '· Cashier'],
    'till.openOrders': ['الطلبات المفتوحة', 'Open orders'],
    'till.cashDrawer': ['درج النقدية', 'Cash drawer'],
    'till.shiftOpen': ['الوردية مفتوحة', 'Shift open'],
    'till.clockIn': ['تسجيل حضور', 'Clock in'],
    'till.break': ['استراحة', 'Break'],
    'till.endShift': ['إغلاق الوردية', 'End shift'],
    'till.signOut': ['خروج', 'Sign out'],
    'till.pinFirstTitle': ['أول مرة: اعمل رمز للكاشير', 'First time: set a cashier PIN'],
    'till.pinFirstBody': ['الرمز من 4 لـ 8 أرقام. هتستخدمه كل مرة تفتح الكاشير، والمشرف بيستخدم رمزه للموافقة على الخصم والحذف.',
      'The PIN is 4 to 8 digits. You use it every time you open the till, and a manager uses theirs to approve a discount or a void.'],
    'till.pin': ['الرمز', 'PIN'],
    'till.pinConfirm': ['تأكيد الرمز', 'Confirm PIN'],
    'till.pinSaveOpen': ['حفظ وفتح الكاشير', 'Save and open the till'],
    'till.pinWhy': ['الرمز إلزامي: هو اللي بيحمي الدرج، وبيه الموافقة بتتطلب للخصم والحذف.',
      'The PIN is required: it guards the drawer, and it is what asks for approval on a discount or a void.'],
    'till.pinTitle': ['رمز الكاشير', 'Cashier PIN'],
    'till.pinBody': ['اكتب رمزك لفتح الشاشة', 'Enter your PIN to open the screen'],
    'till.search': ['ابحث برقم الطلب أو العميل', 'Search order number or customer'],
    'till.filter': ['فلتر', 'Filter'],
    'till.all': ['الكل', 'All'],
    'till.rush': ['فوري', 'Rush'],
    'till.dateTime': ['التاريخ والوقت', 'Date & time'],
    'till.customer': ['العميل', 'Customer'],
    'till.payment': ['الدفع', 'Payment'],
    'till.cashier': ['الكاشير', 'Cashier'],
    'till.openOrder': ['افتح الطلب', 'Open order'],
    'till.noOrdersFilter': ['مفيش طلبات في الفلتر ده', 'No orders in this filter'],
    'till.loadingOrders': ['بنحمّل الطلبات…', 'Loading orders…'],
    'till.usePassword': ['الدخول بكلمة المرور', 'Sign in with password'],
    'till.newOrder': ['طلب جديد', 'New order'],
    'till.preparing': ['بنجهز الكاشير…', 'Preparing the till…'],
    'till.preparingSub': ['بنفتح الوردية والأصناف. ثانية واحدة.', 'Opening the shift and the menu. One moment.'],
    'till.notOpen': ['الكاشير مش فاتح', 'The till is not open'],
    'till.retry': ['إعادة المحاولة', 'Try again'],
    'till.refresh': ['تحديث', 'Refresh'],
    'till.takeaway': ['+ تيك أواي', '+ Takeaway'],
    'till.delivery': ['+ دليفري', '+ Delivery'],
    'till.openShift': ['فتح وردية', 'Open shift'],
    'till.seats': ['كراسي', 'seats'],
    'till.free': ['متاحة', 'Free'],
    'till.noTables': ['مفيش طاولات على الفرع ده', 'No tables at this branch'],
    'till.busy': ['مشغولة من', 'busy of'],
    'till.openOrdersCount': ['طلب مفتوح', 'open orders'],
    'till.noShift': ['مفيش وردية', 'no shift'],
    'till.lines': ['سطر', 'lines'],
    'till.openedAt': ['فتحها', 'opened'],
    'till.noOrder': ['مفيش طلب', 'No order'],
    'till.guests': ['أفراد', 'guests'],
    'till.addons': ['+ إضافات', '+ Add-ons'],
    'till.sizes': ['أحجام', 'sizes'],
    'till.noItems': ['مفيش أصناف. ضيف أصناف من شاشة الأصناف الأول.',
      'No items yet. Add items from the items screen first.'],
    'till.order': ['الطلب', 'Order'],
    'till.sent': ['· أُرسل', '· sent'],
    'till.voided': ['· محذوف', '· voided'],
    'till.edit': ['تعديل', 'Edit'],
    'till.orderEmpty': ['الطلب فاضي. اضغط على صنف.', 'The order is empty. Tap an item.'],
    'till.subtotal': ['المجموع', 'Subtotal'],
    'till.discount': ['خصم', 'Discount'],
    'till.tax': ['ضريبة', 'Tax'],
    'till.total': ['الإجمالي', 'Total'],
    'till.moveMerge': ['نقل / دمج', 'Move / merge'],
    'till.send': ['إرسال للمطبخ', 'Send to kitchen'],
    'till.pay': ['دفع', 'Pay'],
    'till.refund': ['مرتجع — إلغاء بعد التحصيل', 'Refund — void after payment'],
    'till.voidOrder': ['إلغاء الطلب بالكامل', 'Void the whole order'],
    'till.ticketsWaiting': ['تذكرة في الانتظار', 'tickets waiting'],
    'till.allStations': ['كل الأقسام', 'All stations'],
    'till.ticket': ['تذكرة', 'Ticket'],
    'till.reprintShort': ['· إعادة', '· reprint'],
    'till.table': ['طاولة', 'Table'],
    'till.note': ['ملاحظة', 'Note'],
    'till.printed': ['طُبعت', 'Printed'],
    'till.reprint': ['إعادة طباعة', 'Reprint'],
    'till.noTickets': ['مفيش تذاكر في الانتظار. أول ما ترسل طلب للمطبخ هتظهر هنا.',
      'No tickets waiting. As soon as you send an order to the kitchen it shows here.'],
    'till.printNote': ['التذاكر بتطبع على طابعة الشبكة عن طريق بريدج الجهاز. لو مفيش بريدج، التذكرة هنا تعتبر نسخة الشيف.',
      'Tickets print on a network printer through the device bridge. Without a bridge, the ticket here is the chef’s copy.'],
    'till.openSince': ['مفتوحة من', 'Open since'],
    'till.noOpenShift': ['مفيش وردية مفتوحة', 'No open shift'],
    'till.openingCash': ['نقدية افتتاحية', 'Opening cash'],
    'till.shiftSales': ['مبيعات الوردية', 'Shift sales'],
    'till.receipts': ['عدد الفواتير', 'Receipts'],
    'till.cashInDrawer': ['نقدي في الدرج', 'Cash in drawer'],
    'till.cardWallet': ['كارت ومحفظة', 'Card & wallet'],
    'till.expected': ['المتوقع في الدرج', 'Expected in drawer'],
    'till.breaks': ['استراحات الوردية', 'Shift breaks'],
    'till.minutes': ['دقيقة', 'min'],
    'till.onBreakNow': ['· في استراحة الآن', '· on a break now'],
    'till.countedCash': ['النقدية المعدودة', 'Counted cash'],
    'till.closeShift': ['تقفيل الوردية', 'Close shift'],
    'till.over': ['زيادة', 'Over'],
    'till.short': ['عجز', 'Short'],
    'till.balanced': ['مطابق', 'Balanced'],
    'till.expectedShort': ['متوقع', 'Expected'],
    'till.countedShort': ['معدود', 'Counted'],
    'till.diff': ['الفرق', 'Difference'],
    'till.openShiftBody': ['اكتب النقدية اللي في الدرج قبل البيع.', 'Enter the cash in the drawer before selling.'],
    'till.activity': ['سجل الحركات', 'Activity log'],
    'till.orderNo': ['طلب #', 'Order #'],
    'till.noActivity': ['مفيش حركات بعد', 'No activity yet'],
    'till.lineNote': ['ملاحظة على السطر (بدون بصل...)', 'Note on the line (no onion…)'],
    'till.saveNote': ['حفظ الملاحظة', 'Save note'],
    'till.voidLine': ['حذف السطر', 'Void line'],
    'till.voidLineTitle': ['حذف سطر — موافقة مشرف', 'Void a line — manager approval'],
    'till.voidReason': ['سبب الحذف', 'Reason'],
    'till.managerPin': ['رمز المشرف', 'Manager PIN'],
    'till.confirmVoid': ['تأكيد الحذف', 'Confirm the void'],
    'till.discountTitle': ['خصم — موافقة مشرف', 'Discount — manager approval'],
    'till.discountValue': ['قيمة الخصم', 'Discount value'],
    'till.percent': ['نسبة %', 'Percent %'],
    'till.amount': ['مبلغ', 'Amount'],
    'till.applyDiscount': ['تطبيق الخصم', 'Apply the discount'],
    'till.moveTitle': ['نقل الطلب لطاولة', 'Move the order to a table'],
    'till.noFreeTables': ['مفيش طاولات فاضية', 'No free tables'],
    'till.orMerge': ['أو دمج في طلب مفتوح', 'Or merge into an open order'],
    'till.noOtherOrders': ['مفيش طلبات تانية', 'No other orders'],
    'till.chooseSize': ['اختار الحجم', 'Choose a size'],
    'till.cancel': ['إلغاء', 'Cancel'],
    'till.required': ['· مطلوب', '· required'],
    'till.upTo': ['· حتى', '· up to'],
    'till.noteOptional': ['ملاحظة (اختياري)', 'Note (optional)'],
    'till.addToOrder': ['إضافة للطلب', 'Add to the order'],
    'till.charge': ['تحصيل', 'Charge'],
    'till.cash': ['نقدي', 'Cash'],
    'till.card': ['كارت', 'Card'],
    'till.wallet': ['محفظة', 'Wallet'],
    'till.amountField': ['المبلغ', 'Amount'],
    'till.recorded': ['مسجل:', 'Recorded:'],
    'till.addPayment': ['إضافة دفعة', 'Add a payment'],
    'till.paid': ['تم التحصيل', 'Paid'],
    'till.change': ['الباقي للعميل:', 'Change:'],
    'till.lineVoided': ['تم حذف السطر', 'Line voided'],
    'till.discountApplied': ['تم تطبيق الخصم', 'Discount applied'],
    'till.orderMoved': ['تم نقل الطلب', 'Order moved'],
    'till.merged': ['تم الدمج', 'Merged'],
    'till.sentTickets': ['تم إرسال {n} تذكرة للمطبخ', 'Sent {n} tickets to the kitchen'],
    'till.refundReason': ['سبب المرتجع؟', 'Reason for the refund?'],
    'till.voidReasonQ': ['سبب إلغاء الطلب؟', 'Reason for voiding the order?'],
    'till.managerPinQ': ['رمز المشرف؟', 'Manager PIN?'],
    'till.refunded': ['تم المرتجع ورجعت الكميات للمخزن', 'Refunded, and the stock went back'],
    'till.orderVoided': ['تم إلغاء الطلب', 'Order voided'],
    'till.paidWithChange': ['تم التحصيل · الباقي {x}', 'Paid · change {x}'],
    'till.shiftOpened': ['تم فتح الوردية', 'Shift opened'],
    'till.enterCounted': ['اكتب النقدية المعدودة', 'Enter the counted cash'],
    'till.shiftClosed': ['تم تقفيل الوردية', 'Shift closed'],
    'till.ticketBack': ['التذكرة رجعت للطابور', 'The ticket is back in the queue'],
    'till.pinLength': ['الرمز لازم يكون من 4 لـ 8 أرقام', 'The PIN must be 4 to 8 digits'],
    'till.pinMismatch': ['الرمزين مش متطابقين', 'The two PINs do not match'],
    'till.pinWrong': ['الرمز غلط', 'Wrong PIN'],
    'till.serverDown': ['تعذر الوصول للسيرفر', 'Could not reach the server'],
    'till.error': ['حصل خطأ', 'Something went wrong'],
    'till.status.new': ['جديد', 'New'],
    'till.status.preparing': ['قيد التحضير', 'Preparing'],
    'till.status.ready': ['جاهز', 'Ready'],
    'till.status.served': ['مسلّم', 'Served'],
    'till.pay.none': ['غير محدد', 'Unset'],
    'till.pay.cash': ['كاش', 'Cash'],
    'till.pay.card': ['كارت', 'Card'],
    'till.pay.wallet': ['محفظة', 'Wallet'],
    'till.pay.other': ['أخرى', 'Other'],
    'till.pay.mixed': ['مختلط', 'Split'],
    'till.type.dine_in': ['صالة', 'Dine-in'],
    'till.type.takeaway': ['تيك أواي', 'Takeaway'],
    'till.type.delivery': ['دليفري', 'Delivery'],
    'till.log.open': ['فتح طلب', 'Opened an order'],
    'till.log.lineAdd': ['إضافة صنف', 'Added an item'],
    'till.log.lineEdit': ['تعديل سطر', 'Edited a line'],
    'till.log.lineVoid': ['حذف سطر', 'Voided a line'],
    'till.log.discount': ['خصم', 'Discount'],
    'till.log.move': ['نقل طلب', 'Moved an order'],
    'till.log.merge': ['دمج طلب', 'Merged an order'],
    'till.log.send': ['إرسال للمطبخ', 'Sent to the kitchen'],
    'till.log.close': ['تحصيل', 'Took payment'],
    'till.log.void': ['إلغاء طلب', 'Voided an order'],
    'till.log.reprint': ['إعادة طباعة تذكرة', 'Reprinted a ticket'],
    'till.log.shiftOpen': ['فتح وردية', 'Opened the shift'],
    'till.log.shiftClose': ['تقفيل وردية', 'Closed the shift'],
    'till.log.pin': ['تغيير رمز', 'Changed a PIN']
  };

  /* The strings the earlier dictionary already carried. Kept as a bridge so no
     screen that is still waiting for its own stage lost its English. */
  var LEGACY = {
    "اللوحة": "Dashboard",
    "المبيعات": "Sales",
    "استيراد": "Import",
    "الأصناف": "Items",
    "المواد": "Materials",
    "المشتريات": "Purchases",
    "المخزون": "Inventory",
    "التصنيع": "Production",
    "الانحرافات": "Variance",
    "التقفيل": "Close",
    "الإعدادات": "Settings",
    "الشركة": "Company",
    "الفرع": "Branch",
    "الفترة": "Period",
    "كل الشركات": "All companies",
    "كل الفروع": "All branches",
    "لوحة المؤشرات": "Dashboard",
    "استيراد مبيعات الكاشير": "Cashier sales import",
    "الأصناف والوصفات": "Items & recipes",
    "المواد الخام والتحضيرات": "Raw materials & preps",
    "المخزون والجرد": "Inventory & counts",
    "التصنيع (التحضيرات)": "Production (preps)",
    "تحليل الانحرافات": "Variance analysis",
    "التقفيل الشهري": "Monthly close",
    "صافي المبيعات": "Net sales",
    "نسبة التكلفة الفعلية": "Actual cost %",
    "التكلفة النظرية": "Theoretical cost",
    "انحراف التكلفة": "Cost variance",
    "الكميات": "Units",
    "متوسط سعر الوحدة": "Avg unit price",
    "أصناف مباعة": "Items sold",
    "التكلفة الفعلية": "Actual cost",
    "إجمالي الانحراف": "Total variance",
    "قيمة المشتريات": "Purchases value",
    "عدد سجلات الشراء": "Purchase records",
    "مواد تم شراؤها": "Materials bought",
    "مقارنة الفروع": "Branch comparison",
    "المبيعات بالفروع": "Sales by branch",
    "أكبر انحرافات المواد": "Top material variances",
    "المبيعات حسب الصنف": "Sales by item",
    "أحدث التسجيلات": "Latest entries",
    "تسجيل مبيعات": "Add sale",
    "تسجيل شراء": "Add purchase",
    "تسجيل جرد": "Add count",
    "تسجيل تصنيع": "Add production",
    "إضافة صنف": "Add item",
    "إضافة مادة": "Add material",
    "وصفة الصنف": "Item recipe",
    "وصفة تحضير": "Prep recipe",
    "إضافة مستخدم": "Add user",
    "إضافة شركة": "Add company",
    "إضافة فرع": "Add branch",
    "إضافة مكون": "Add component",
    "إضافة": "Add",
    "حفظ": "Save",
    "تعديل": "Edit",
    "إيقاف": "Deactivate",
    "تنشيط": "Activate",
    "إلغاء": "Cancel",
    "تفعيل": "Activate",
    "إلغاء التفعيل": "Deactivate",
    "الحالة": "Status",
    "الدور": "Role",
    "الاسم": "Name",
    "النطاق": "Scope",
    "التصنيف": "Category",
    "سعر البيع": "Sell price",
    "التكلفة": "Cost",
    "% التكلفة": "Cost %",
    "هامش": "Margin",
    "الوحدة": "Unit",
    "متوسط السعر": "Avg price",
    "الدفعة": "Batch",
    "دفعات": "Batches",
    "التاريخ": "Date",
    "كمية": "Qty",
    "سعر": "Price",
    "النوع": "Type",
    "فاقد %": "Waste %",
    "أول": "Opening",
    "آخر": "Closing",
    "فعلي": "Actual",
    "نظري": "Theoretical",
    "الفرق": "Diff",
    "القيمة": "Value",
    "المادة": "Material",
    "الصنف": "Item",
    "الخطوة": "Step",
    "الحالي": "Current",
    "نشط": "Active",
    "موقوف": "Inactive",
    "تم": "Done",
    "لم يتم": "Not done",
    "تلقائي": "Auto",
    "مفتوحة": "Open",
    "مقفلة": "Closed",
    "المستخدمون": "Users",
    "المستخدم الحالي": "Current user",
    "الشركات والفروع": "Companies & branches",
    "تفعيل البرنامج": "Activation",
    "المستهدفات": "Targets",
    "النسخ الاحتياطي والأرشفة": "Backup & archive",
    "التطبيق والتثبيت": "App & install",
    "الحماية (رمز الدخول)": "Security (PIN)",
    "بيشتغل بعد النشر فقط": "Hosted-only features",
    "ما هو غير حقيقي في النسخة دي": "What is not real yet",
    "نسبة تكلفة الطعام المستهدفة %": "Target food cost %",
    "العملة": "Currency",
    "مفتاح التفعيل": "Activation key",
    "مصدر البيانات": "Data source",
    "ربط الأعمدة": "Column mapping",
    "المطابقة": "Matching",
    "آخر استيراد": "Last import",
    "أكواد متعلمة": "Learned codes",
    "حالة الجرد": "Count status",
    "حركة المواد": "Material movement",
    "ملخص حسب المادة": "Summary by material",
    "أحدث سجلات الشراء": "Latest purchases",
    "أحدث سجلات التصنيع": "Latest production",
    "نظري مقابل فعلي": "Theoretical vs actual",
    "خطوات التقفيل": "Close checklist",
    "ملخص الفترة": "Period summary",
    "تقفيل الفترة": "Close period",
    "إلغاء التقفيل": "Reopen period",
    "نسخة JSON": "JSON backup",
    "تصدير CSV/إكسل": "Export CSV/Excel",
    "تصدير Excel": "Export Excel",
    "استيراد نسخة": "Import backup",
    "رفع على Google Drive": "Upload to Google Drive",
    "اقفل البرنامج الآن": "Lock now",
    "إزالة الرمز": "Remove PIN",
    "تفعيل الرمز": "Set PIN",
    "تغيير الرمز": "Change PIN",
    "مسح البيانات التجريبية": "Clear demo data",
    "استعادة البيانات التجريبية": "Restore demo data",
    "تحليل البيانات": "Parse data",
    "رفع ملف CSV": "Upload CSV",
    "نموذج للتجربة": "Load sample",
    "مطابقة الأكواد": "Match codes",
    "الفرع الافتراضي": "Default branch",
    "الفرع (اختياري)": "Branch (optional)",
    "كود الصنف": "Item code",
    "الكمية": "Qty",
    "طباعة / PDF": "Print / PDF",
    "اللغة": "Language",
    "عربي": "Arabic",
    "إنجليزي": "English",
    "دخول": "Sign in",
    "الدخول باسم": "Sign in as",
    "الإدارة": "Admin",
    "الكاشير": "Cashier",
    "الحسابات": "Accounts",
    "الباك أوفيس": "Back office",
    "المخازن": "Warehouses",
    "مستند تحويل بين المخازن": "Warehouse transfer",
    "حالة الجرد لكل مخزن": "Count status by warehouse",
    "مستندات التحويل": "Transfer documents",
    "إضافة مخزن": "Add warehouse",
    "مخازن النطاق": "Warehouses in scope",
    "بنود الجرد المسجلة": "Recorded count lines",
    "حفظ المستند": "Save document",
    "إضافة بند": "Add line",
    "الوردية": "Shift",
    "فتح وردية": "Open shift",
    "تقفيل الوردية": "Close shift",
    "تقرير الوردية": "Shift report",
    "تعليق": "Hold",
    "تسجيل البيع": "Complete sale",
    "نقدية بداية الوردية": "Opening cash",
    "خصم البنود": "Line discounts",
    "خصم الفاتورة": "Bill discount",
    "المدفوعات": "Payments",
    "درج النقدية": "Cash drawer",
    "المتوقع في الدرج": "Expected in drawer",
    "النقدية المعدودة": "Counted cash",
    "فواتير معلّقة": "Held orders",
    "استرجاع": "Resume",
    "المدفوع نقداً": "Cash tendered",
    "الباقي": "Change",
    "شاشة بيع سريعة": "Quick POS",
    "الإدارة والتقارير": "Management & reports",
    "إجراءات الفتح والتقفيل": "Opening & closing checks",
    "دخول Var": "Enter Var",
    "دخول الباك أوفيس": "Enter back office",
    "رجوع": "Back",
    "اللغة والاتجاه": "Language & direction",
    "كاشير تجريبي": "Demo cashier",
    "الفاتورة": "Receipt",
    "الفرع والأصناف": "Branch & items",
    "إلغاء الفاتورة": "Clear receipt",
    "الإجمالي": "Total",
    "حالة النظام": "System status",
    "البيانات الرئيسية": "Master data",
    "أدوات سريعة": "Quick tools",
    "الإعدادات والصلاحيات": "Settings & permissions",
    "شجرة الحسابات": "Chart of accounts",
    "قيد يومية": "Journal entry",
    "أحدث القيود": "Latest entries",
    "الميزان": "Trial balance",
    "إجمالي المدين": "Total debit",
    "إجمالي الدائن": "Total credit",
    "قيود اليومية": "Journal entries",
    "ترحيل مشتريات ومبيعات وتكلفة الفترة": "Post period purchases, sales and food cost",
    "رمز الدخول (PIN)": "PIN",
    "الرمز الحالي": "Current PIN",
    "تأكيد الرمز": "Confirm PIN",
    "رمز جديد (4 إلى 8 أرقام)": "New PIN (4–8 digits)",
    "اسم الشركة": "Company name",
    "اسم الفرع": "Branch name",
    "اسم المستخدم": "User name",
    "اسم الصنف": "Item name",
    "كود الصنف (للكاشير)": "Item code (POS)",
    "مثال: برجر لحم": "e.g. Beef burger",
    "مثال: لحم بقري مفروم": "e.g. Minced beef",
    "التاريخ,الكود,الكمية,الفرع": "Date,Code,Qty,Branch",
    "بحث بالاسم أو الكود": "Search by name or code",
    "مثال: مخزن البار": "e.g. Bar store"
  };

  /* Filled in below: Arabic text -> English, for the DOM pass. */
  var AR2EN = {};
  /* Patterns for text the dictionary cannot match exactly, because a value is
     glued into the middle of it. [regexp, english] with $1 for the value. */
  var RULES = [
    [/^إصدار\s+(.*)$/, 'Version $1'],
    [/^إصدار$/, 'Version']
  ];

  var LANG = 'ar';
  var listeners = [];

  function entries() {
    var out = [];
    for (var k in D) if (Object.prototype.hasOwnProperty.call(D, k)) out.push([k, D[k]]);
    return out;
  }
  function hasArabic(s) { return /[\u0600-\u06FF]/.test(s || ''); }

  entries().forEach(function (e) {
    var ar = e[1][0], en = e[1][1];
    if (ar && en && ar !== en && !AR2EN[ar]) AR2EN[ar] = en;
  });
  Object.keys(LEGACY).forEach(function (ar) { if (!AR2EN[ar]) AR2EN[ar] = LEGACY[ar]; });

  function t(key, vars) {
    var e = D[key];
    if (!e) {
      if (global.console) console.warn('i18n: missing key', key);
      return key;
    }
    var s = (LANG === 'ar' ? e[0] : e[1]) || e[0] || '';
    if (vars) {
      s = s.replace(/\{(\w+)\}/g, function (m, name) {
        return vars[name] === undefined || vars[name] === null ? m : String(vars[name]);
      });
    }
    return s;
  }

  /* ---------- numbers and dates ---------- */
  function digitize(s) {
    if (LANG === 'ar' && AR_DIGITS) {
      return s.replace(/[0-9]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[+d]; });
    }
    return s;
  }
  /* num: at most `max` decimals (no padding). money: always two. */
  function num(v, max) {
    var n = Number(v);
    if (!isFinite(n)) n = 0;
    var opts = { maximumFractionDigits: max === undefined ? 2 : max };
    return digitize(n.toLocaleString('en-US', opts));
  }
  function money(v) {
    var n = Number(v);
    if (!isFinite(n)) n = 0;
    return digitize(n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  }

  var MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTHS_AR_FULL = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  var MONTHS_EN_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function months() { return (LANG === 'ar' ? MONTHS_AR_FULL : MONTHS_EN_FULL).slice(); }
  function toDate(v) {
    if (!v) return null;
    var d = v instanceof Date ? v : new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function date(v) {
    var d = toDate(v);
    if (!d) return '';
    if (LANG === 'ar') return digitize(pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear());
    return d.getDate() + ' ' + MONTHS_EN[d.getMonth()] + ' ' + d.getFullYear();
  }
  function dateShort(v) {
    var d = toDate(v);
    if (!d) return '';
    if (LANG === 'ar') return digitize(pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1));
    return d.getDate() + ' ' + MONTHS_EN[d.getMonth()];
  }
  function time(v) {
    var d = toDate(v);
    if (!d) return '';
    if (LANG === 'ar') return digitize(pad2(d.getHours()) + ':' + pad2(d.getMinutes()));
    var h = d.getHours(), m = pad2(d.getMinutes()), ap = h < 12 ? 'AM' : 'PM';
    h = h % 12; if (!h) h = 12;
    return h + ':' + m + ' ' + ap;
  }
  function dateTime(v) {
    var d = toDate(v);
    if (!d) return '';
    return date(d) + ' · ' + time(d);
  }

  /* ---------- the DOM pass ---------- */
  function translateText(raw) {
    var key = String(raw).trim();
    if (!key || !hasArabic(key)) return raw;
    if (AR2EN[key]) return raw.replace(key, AR2EN[key]);
    for (var i = 0; i < RULES.length; i++) {
      if (RULES[i][0].test(key)) return raw.replace(key, key.replace(RULES[i][0], RULES[i][1]));
    }
    return raw;
  }

  function apply(root) {
    root = root || document.body;
    if (!root) return;
    document.documentElement.lang = LANG;
    document.documentElement.dir = LANG === 'ar' ? 'rtl' : 'ltr';
    document.title = t('app.title');
    // markup that carries its key, in either language
    root.querySelectorAll('[data-i18n]').forEach(function (el) {
      el.textContent = t(el.getAttribute('data-i18n'));
    });
    root.querySelectorAll('[data-i18n-placeholder]').forEach(function (el) {
      el.setAttribute('placeholder', t(el.getAttribute('data-i18n-placeholder')));
    });
    root.querySelectorAll('[data-i18n-title]').forEach(function (el) {
      el.setAttribute('title', t(el.getAttribute('data-i18n-title')));
    });
    root.querySelectorAll('[data-i18n-aria]').forEach(function (el) {
      el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria')));
    });
    if (LANG === 'ar') return;                 // Arabic is what is written on screen
    var skip = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1 };
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    var nodes = [], n;
    while ((n = walker.nextNode())) nodes.push(n);
    nodes.forEach(function (node) {
      var p = node.parentNode;
      if (!p || skip[p.nodeName]) return;
      // a person's name, a branch name, an item name: data, not UI text
      if (p.closest && p.closest('[data-i18n-skip]')) return;
      node.nodeValue = translateText(node.nodeValue);
    });
    root.querySelectorAll('[placeholder],[title],[aria-label]').forEach(function (el) {
      if (el.closest('[data-i18n-skip]')) return;
      ['placeholder', 'title', 'aria-label'].forEach(function (name) {
        var v = el.getAttribute(name);
        if (!v) return;
        var out = translateText(v);
        if (out !== v) el.setAttribute(name, out);
      });
    });
    root.querySelectorAll('option').forEach(function (o) {
      var v = translateText(o.textContent);
      if (v !== o.textContent) o.textContent = v;
    });
  }

  /* ---------- remembering the choice ---------- */
  function userKey() {
    try {
      var u = (global.DB && DB.currentUserId) || '';
      return 'costra.lang' + (u ? '.' + u : '');
    } catch (e) { return 'costra.lang'; }
  }
  function read(k) { try { return global.localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function write(k, v) { try { global.localStorage.setItem(k, v); } catch (e) {} }

  function resolve() {
    // ?lang=en opens the app in that language and remembers it (a link to send someone)
    try {
      var q = String((global.location && location.search) || '').match(/[?&]lang=(ar|en)\b/);
      if (q) { write(userKey(), q[1]); return q[1]; }
    } catch (e) {}
    var own = read(userKey());
    if (own === 'ar' || own === 'en') return own;
    try {
      if (global.DB && DB.settings && (DB.settings.lang === 'ar' || DB.settings.lang === 'en')) return DB.settings.lang;
    } catch (e) {}
    return 'ar';
  }
  function lang() { return LANG; }

  function setLang(next, opts) {
    LANG = next === 'en' ? 'en' : 'ar';
    write(userKey(), LANG);
    try {
      if (global.DB && DB.settings) { DB.settings.lang = LANG; if (typeof global.saveDB === 'function') global.saveDB(); }
    } catch (e) {}
    apply();
    listeners.forEach(function (fn) { try { fn(LANG); } catch (e) {} });
    if (!(opts && opts.silent) && typeof global.renderAll === 'function') {
      try { global.renderAll(); } catch (e) {}
    }
  }
  function onChange(fn) { listeners.push(fn); }

  function start() {
    LANG = resolve();
    apply();
  }

  var I18N = {
    t: t, lang: lang, setLang: setLang, apply: apply, start: start, onChange: onChange,
    num: num, money: money, date: date, dateShort: dateShort, time: time, dateTime: dateTime, months: months,
    dict: D, ar2en: AR2EN, has: function (k) { return !!D[k]; }
  };
  global.I18N = I18N;

  /* names the app already calls */
  global.t = t;
  global.curLang = lang;
  global.setLang = setLang;
  global.applyLang = apply;
  global.translateDOM = function (root) { apply(root); };
  global.Lnum = num;
  global.Lmoney = money;
  global.Ldate = date;
  global.LdateShort = dateShort;
  global.Lmonths = months;
  global.Ltime = time;
  global.LdateTime = dateTime;

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})(window);
