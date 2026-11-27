/**
 * Default website content. Every block is editable from the dashboard (Website content).
 * Text marked [placeholder] must be replaced by the doctor with real information.
 * Markdown-light format: blank line = paragraph, "## " = heading, "- " = bullet.
 */
export const CONTENT_DEFAULTS: Record<string, { ar: string; en: string }> = {
  "home.hero": {
    ar: "احجز موعدك مع د. محمد مغربي في عيادات المهندسين والتجمع الخامس، أو احجز استشارة أونلاين من أي مكان.",
    en: "Book your appointment with Dr. Mohamed Maghraby at the Mohandessin and Fifth Settlement clinics, or book an online consultation from anywhere.",
  },
  "about.bio": {
    ar: `د. محمد مغربي طبيب أمراض نفسية وعصبية (Neuropsychiatrist)، يستقبل المرضى في عيادتيه بالمهندسين (جامعة الدول العربية) والتجمع الخامس (CMC)، ويقدّم استشارات أونلاين عبر زووم للمرضى داخل مصر وخارجها.

## التوعية بالصحة النفسية والعصبية
يحرص الدكتور على نشر محتوى توعوي مبسّط عن الصحة النفسية وأمراض المخ والأعصاب على فيسبوك وإنستجرام ويوتيوب وتيك توك، ليساعد الناس على فهم ما يمرّون به ومتى يحتاجون إلى استشارة طبيب.

## كيف تحجز
اختر العيادة الأقرب لك أو الاستشارة الأونلاين، ثم اختر اليوم والفترة المناسبين وادفع أونلاين أو بالتحويل. الدخول بأسبقية الحضور داخل الفترة المحجوزة.`,
    en: `Dr. Mohamed Maghraby is a neuropsychiatrist. He sees patients at his clinics in Mohandessin (Gameat El Dowal) and the Fifth Settlement (CMC), and offers online consultations on Zoom for patients inside and outside Egypt.

## Mental and neurological health awareness
The doctor shares simple awareness content about mental health and neurological conditions on Facebook, Instagram, YouTube and TikTok, to help people understand what they are going through and when to see a doctor.

## How to book
Choose the clinic nearest to you or the online consultation, pick a day and period, then pay online or by transfer. Entry is in order of arrival within the booked period.`,
  },
  "faq": {
    ar: [
      "س: كيف أحجز موعدًا؟",
      "ج: اضغط «احجز الآن»، اختر العيادة أو الاستشارة الأونلاين، ثم اليوم والفترة ونوع الكشف، وأكمل الدفع. ستصلك رسالة تأكيد برقم الحجز.",
      "",
      "س: ما سعر الكشف؟",
      "ج: الأسعار تختلف حسب الفرع ونوع الكشف، وهي معروضة دائمًا في صفحة الأسعار ومحدّثة من النظام مباشرة.",
      "",
      "س: ما هو الكشف المستعجل؟",
      "ج: عدد محدود من الأماكن في كل فترة يُحجز بسعر الكشف المستعجل، ويمكن اختياره عند امتلاء الكشف العادي أو في أي وقت.",
      "",
      "س: هل الاستشارة الأونلاين متاحة خارج مصر؟",
      "ج: نعم، الاستشارة الأونلاين عبر زووم متاحة داخل مصر وخارجها، وتُعرض المواعيد بتوقيت القاهرة وبتوقيت جهازك.",
      "",
      "س: كيف أغيّر موعدي أو ألغيه؟",
      "ج: من صفحة «حجوزاتي» يمكنك نقل الموعد أو إلغاؤه في حدود المواعيد المذكورة في سياسة الحجز والإلغاء.",
      "",
      "س: كيف أدفع عن طريق إنستاباي أو فودافون كاش؟",
      "ج: اختر «تحويل إنستاباي أو فودافون كاش» في خطوة الدفع، حوّل المبلغ الظاهر على الرقم المعروض، ثم أرسل صورة التحويل على واتساب أو ارفعها في الموقع. يتأكد الحجز بعد مراجعة التحويل.",
      "",
      "س: هل الدخول بالدور؟",
      "ج: نعم، الدخول بأسبقية الحضور داخل الفترة المحجوزة.",
    ].join("\n"),
    en: [
      "Q: How do I book an appointment?",
      "A: Tap “Book now”, choose a clinic or the online consultation, then the day, the period and the visit type, and complete the payment. You will receive a confirmation with your booking code.",
      "",
      "Q: How much is a visit?",
      "A: Prices depend on the branch and the visit type. They are always shown on the Prices page, straight from the system.",
      "",
      "Q: What is an urgent visit?",
      "A: Each period has a small number of places booked at the urgent price. You can choose it when regular places are full, or at any time.",
      "",
      "Q: Does the online consultation work outside Egypt?",
      "A: Yes. Online consultations are held on Zoom inside and outside Egypt. Times are shown in Cairo time and in your device's time.",
      "",
      "Q: How do I change or cancel my appointment?",
      "A: From “My bookings” you can move or cancel your appointment within the limits stated in the booking and cancellation policy.",
      "",
      "Q: How do I pay with InstaPay or Vodafone Cash?",
      "A: Choose “InstaPay or Vodafone Cash transfer” at the payment step, transfer the amount shown to the number shown, then send the transfer screenshot on WhatsApp or upload it on the site. The booking is confirmed once the transfer is checked.",
      "",
      "Q: Is entry in order of arrival?",
      "A: Yes. Entry is in order of arrival within the booked period.",
    ].join("\n"),
  },
  "legal.privacy": {
    ar: `## ما الذي نجمعه ولماذا
نجمع الاسم والسن ورقم الهاتف والبريد الإلكتروني وبيانات الحجز والدفع لتنظيم مواعيدك والتواصل معك. وإذا رفعت روشتات أو تحاليل أو أشعة فإنها تُحفظ لاستخدام الطبيب المعالج فقط.

## من يرى بياناتك
- الملفات الطبية (الروشتات والتحاليل والأشعة): الطبيب فقط.
- موظفو الحجز: بيانات الحجز والتواصل فقط.
- لا أحد غير ذلك. لا نبيع بياناتك ولا نشاركها مع أي جهة إعلانية.

## موافقتك على معالجة البيانات الصحية
البيانات الصحية بيانات شخصية حساسة وفق قانون حماية البيانات الشخصية المصري رقم 151 لسنة 2020. نطلب موافقتك الصريحة عند إنشاء الحساب ونسجل وقتها ونسخة السياسة التي وافقت عليها.

## التخزين والأمان
تُحفظ البيانات مشفّرة أثناء النقل، والملفات في مخزن خاص لا يُفتح إلا عبر روابط مؤقتة بعد التحقق من الصلاحية. كل فتح لملف مريض أو مستند يُسجَّل في سجل العمليات.

## مدة الاحتفاظ
نحتفظ بالبيانات طوال فترة استخدامك للخدمة. عند طلب الحذف نحذف بياناتك ونُبقي فقط على السجلات المالية بعد إخفاء هويتها، كما يلزم القانون.

## حقوقك
لك حق الاطلاع على بياناتك وتصحيحها وطلب نسخة منها أو حذفها، من صفحة الإعدادات في حسابك أو بالتواصل معنا.

## التواصل
للاستفسار عن الخصوصية تواصل معنا على أرقام العيادة المعروضة في صفحة التواصل.`,
    en: `## What we collect and why
We collect your name, age, phone number, email address, and booking and payment details to organise your appointments and contact you. Prescriptions, lab results or scans you upload are kept for the treating doctor's use only.

## Who can see your data
- Medical documents (prescriptions, lab results, scans): the doctor only.
- Booking staff: booking and contact details only.
- Nobody else. We do not sell your data or share it with advertisers.

## Your consent to processing health data
Health data is sensitive personal data under Egypt's Personal Data Protection Law (Law 151 of 2020). We ask for your explicit consent when you create an account and record when you gave it and which policy version you accepted.

## Storage and security
Data is encrypted in transit. Files are kept in a private store and open only through short-lived links after your access is checked. Every time a patient file or document is opened, it is recorded in the audit log.

## Retention
We keep your data while you use the service. When you ask for deletion we delete your data and keep only anonymised financial records, as the law requires.

## Your rights
You can access, correct, export or delete your data from your account settings or by contacting us.

## Contact
For privacy questions, contact us on the clinic numbers shown on the Contact page.`,
  },
  "legal.terms": {
    ar: `## استخدام الموقع
هذا الموقع مخصص لحجز المواعيد مع د. محمد مغربي وإدارة حجوزاتك، ولا يقدم أي استشارة طبية.

## الحساب
أنت مسؤول عن صحة البيانات التي تدخلها وعن سرية كلمة المرور. يمكنك إضافة أكثر من مريض في حساب واحد (مثل طفل أو قريب مسن) بشرط أن تكون مخولًا بذلك.

## الحجز والدفع
يتأكد الحجز بعد نجاح الدفع أو مراجعة التحويل. الأسعار المعروضة وقت الحجز هي التي تُطبق على حجزك. الدخول بأسبقية الحضور داخل الفترة.

## سوء الاستخدام
يحق للعيادة إيقاف الحجز الأونلاين لأي حساب يسيء استخدام النظام، مثل حجز أماكن متكررة دون دفع.

## التعديلات
قد نحدّث هذه الشروط، ويظهر تاريخ آخر تحديث أعلى الصفحة.`,
    en: `## Using the site
This site is for booking appointments with Dr. Mohamed Maghraby and managing your bookings. It gives no medical advice.

## Your account
You are responsible for the accuracy of the details you enter and for keeping your password secret. You can add more than one patient to one account (for example a child or an elderly relative) if you are authorised to do so.

## Booking and payment
A booking is confirmed once the payment succeeds or the transfer is checked. The price shown when you book is the price applied to your booking. Entry is in order of arrival within the period.

## Misuse
The clinic may stop online booking for any account that misuses the system, for example by repeatedly holding places without paying.

## Changes
We may update these terms. The last-updated date is shown at the top of the page.`,
  },
  "legal.disclaimer": {
    ar: `## إخلاء المسؤولية الطبية
هذا الموقع للحجز فقط ولا يقدم أي نصيحة أو تشخيص طبي، ولا يغني عن الكشف.

## في حالات الطوارئ
في حالة الطوارئ توجّه فورًا إلى أقرب مستشفى أو اتصل بالإسعاف على 123.`,
    en: `## Medical disclaimer
This site is for booking only. It gives no medical advice or diagnosis and does not replace a consultation.

## In an emergency
In an emergency, go to the nearest hospital immediately or call the ambulance on 123.`,
  },
  "legal.telemedicine": {
    ar: `## الموافقة على الاستشارة عن بُعد
- تتم الاستشارة الأونلاين عبر زووم بالفيديو، ويُرسل الرابط بعد تأكيد الحجز.
- الاستشارة عن بُعد لها حدود، فقد لا يتمكن الطبيب من إجراء فحص سريري كامل، وقد يطلب منك زيارة العيادة أو إجراء فحوصات.
- يُفضّل أن تكون في مكان هادئ وخاص وباتصال إنترنت جيد.
- لا تُسجَّل الجلسة بدون موافقة الطرفين.
- الاستشارة الأونلاين غير مناسبة لحالات الطوارئ.`,
    en: `## Consent to online consultation
- Online consultations are held by video on Zoom. The link is sent once the booking is confirmed.
- Remote consultations have limits: the doctor may not be able to perform a full physical examination and may ask you to visit the clinic or have tests done.
- Please be in a quiet, private place with a good internet connection.
- The session is not recorded without the consent of both sides.
- Online consultations are not suitable for emergencies.`,
  },
  "legal.cookies": {
    ar: `## ملفات تعريف الارتباط
نستخدم ملفات تعريف الارتباط الضرورية فقط: ملف لتسجيل الدخول وملف لحفظ اختيار اللغة. لا نستخدم ملفات تتبع أو إعلانات.`,
    en: `## Cookies
We use essential cookies only: one to keep you signed in and one to remember your language. We use no tracking or advertising cookies.`,
  },
};
