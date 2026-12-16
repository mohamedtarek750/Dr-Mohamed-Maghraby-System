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
اختر العيادة الأقرب لك أو الاستشارة الأونلاين، ثم اختر اليوم والفترة المناسبين وادفع أونلاين أو بالتحويل. في العيادات الدخول بأسبقية الحضور داخل الفترة المحجوزة.`,
    en: `Dr. Mohamed Maghraby is a neuropsychiatrist. He sees patients at his clinics in Mohandessin (Gameat El Dowal) and the Fifth Settlement (CMC), and offers online consultations on Zoom for patients inside and outside Egypt.

## Mental and neurological health awareness
The doctor shares simple awareness content about mental health and neurological conditions on Facebook, Instagram, YouTube and TikTok, to help people understand what they are going through and when to see a doctor.

## How to book
Choose the clinic nearest to you or the online consultation, pick a day and period, then pay online or by transfer. At the clinics, entry is in order of arrival within the booked period.`,
  },
  "faq": {
    ar: [
      "س: كيف أحجز موعدًا؟",
      "ج: اضغط «احجز الآن»، اختر العيادة أو الاستشارة الأونلاين، ثم اليوم والفترة ونوع الكشف، وأكمل الدفع. ستصلك رسالة تأكيد برقم الحجز.",
      "",
      "س: ما هو الكشف المستعجل؟",
      "ج: عدد محدود من الأماكن في كل فترة يُحجز بسعر الكشف المستعجل، ويُتاح فقط عندما تمتلئ أماكن الكشف العادي في الفترة.",
      "",
      "س: هل الاستشارة الأونلاين متاحة خارج مصر؟",
      "ج: نعم، الاستشارة الأونلاين عبر زووم متاحة داخل مصر وخارجها من السبت إلى الأربعاء. تختار اليوم المناسب، ثم يتواصل معك فريق العيادة لتحديد الساعة بالتنسيق مع الدكتور.",
      "",
      "س: كيف أغيّر موعدي أو ألغيه؟",
      "ج: من صفحة «حجوزاتي» يمكنك نقل الموعد أو إلغاؤه في حدود المواعيد المذكورة في سياسة الحجز والإلغاء.",
      "",
      "س: كيف أدفع عن طريق إنستاباي أو فودافون كاش؟",
      "ج: اختر «تحويل إنستاباي أو فودافون كاش» في خطوة الدفع، حوّل المبلغ الظاهر على الرقم المعروض، ثم أرسل صورة التحويل على واتساب أو ارفعها في الموقع. يتأكد الحجز بعد مراجعة التحويل.",
      "",
      "س: هل الدخول بالدور؟",
      "ج: في العيادات نعم، الدخول بأسبقية الحضور داخل الفترة المحجوزة. أما الاستشارة الأونلاين فلها ساعة محددة يرسلها لك فريق العيادة.",
    ].join("\n"),
    en: [
      "Q: How do I book an appointment?",
      "A: Tap “Book now”, choose a clinic or the online consultation, then the day, the period and the visit type, and complete the payment. You will receive a confirmation with your booking code.",
      "",
      "Q: What is an urgent visit?",
      "A: Each period has a small number of places booked at the urgent price. They open only once the regular places in that period are full.",
      "",
      "Q: Does the online consultation work outside Egypt?",
      "A: Yes. Online consultations are held on Zoom inside and outside Egypt, Saturday to Wednesday. You choose the day, then the clinic team contacts you to set the exact time with the doctor.",
      "",
      "Q: How do I change or cancel my appointment?",
      "A: From “My bookings” you can move or cancel your appointment within the limits stated in the booking and cancellation policy.",
      "",
      "Q: How do I pay with InstaPay or Vodafone Cash?",
      "A: Choose “InstaPay or Vodafone Cash transfer” at the payment step, transfer the amount shown to the number shown, then send the transfer screenshot on WhatsApp or upload it on the site. The booking is confirmed once the transfer is checked.",
      "",
      "Q: Is entry in order of arrival?",
      "A: At the clinics, yes: entry is in order of arrival within the booked period. Online consultations get a set time from the clinic team.",
    ].join("\n"),
  },
  "legal.privacy": {
    ar: `## ما الذي نجمعه ولماذا
نجمع الاسم وتاريخ الميلاد أو السن ورقم الهاتف والبريد الإلكتروني وبيانات الحجز والدفع لتنظيم مواعيدك والتواصل معك. وإذا رفعت روشتات أو تحاليل أو أشعة، أو كتبت أدويتك وأسئلتك للطبيب، فإنها تُحفظ لاستخدام الطبيب المعالج.

## المسؤول عن بياناتك
العيادة هي المسؤولة عن بياناتك والمتحكمة فيها. أما الشركة التي تقدّم النظام تقنيًا فتعالج البيانات نيابة عن العيادة ووفق تعليماتها فقط، ولا تستخدمها لأي غرض آخر.

## من يرى بياناتك
- لا يرى بياناتك إلا الطبيب والفريق المصرّح له في العيادة، وكلٌّ بقدر ما يحتاجه عمله: الملفات الطبية للطبيب، وبيانات الحجز والتواصل لموظفي الحجز.
- لا يستطيع أي مريض رؤية بيانات مريض آخر.
- لا نبيع بياناتك ولا نشاركها مع أي جهة إعلانية.

## أين تُحفظ بياناتك
تُحفظ بياناتك على خوادم مزوّد استضافة سحابية في مدينة فرانكفورت بألمانيا، وتُحفظ ملفاتك (الروشتات والتحاليل والأشعة والإيصالات) في مخزن ملفات خاص غير عام لدى مزوّد سحابي داخل الاتحاد الأوروبي. يحمل المزوّدان شهادات أمان دولية معتمدة، وتُشفَّر البيانات والملفات أثناء تخزينها وأثناء نقلها. لا تُفتح الملفات إلا عبر روابط مؤقتة بعد التحقق من الصلاحية، وكل فتح لملف مريض أو مستند يُسجَّل في سجل العمليات.

## موافقتك
البيانات الصحية بيانات شخصية حساسة وفق قانون حماية البيانات الشخصية المصري رقم 151 لسنة 2020. ولأن الخوادم خارج مصر، نطلب عند إنشاء الحساب موافقتك الصريحة على معالجة بياناتك الصحية وعلى نقلها وتخزينها خارج مصر، ونسجل وقت موافقتك ونسخة السياسة التي وافقت عليها.

## مدة الاحتفاظ
نحتفظ بالبيانات طوال فترة استخدامك للخدمة. عند طلب الحذف نحذف بياناتك ونُبقي فقط على السجلات المالية بعد إخفاء هويتها، كما يلزم القانون.

## حقوقك
لك حق الاطلاع على بياناتك وتصحيحها وتنزيل نسخة منها ومن ملفاتك أو حذفها، من صفحة الإعدادات في حسابك أو بالتواصل معنا.

## التواصل
للاستفسار عن الخصوصية تواصل معنا على أرقام العيادة المعروضة في صفحة التواصل.`,
    en: `## What we collect and why
We collect your name, date of birth or age, phone number, email address, and booking and payment details to organise your appointments and contact you. Prescriptions, lab results or scans you upload, and the medicines and questions you write for the doctor, are kept for the treating doctor's use.

## Who is responsible for your data
The clinic is responsible for your data and controls it. The company that provides the system technically processes the data on the clinic's behalf and on its instructions only, and uses it for nothing else.

## Who can see your data
- Only the doctor and the clinic's authorised team, each as far as their work needs: medical files for the doctor, booking and contact details for booking staff.
- No patient can see another patient's data.
- We do not sell your data or share it with advertisers.

## Where your data is kept
Your data is kept on the servers of a cloud hosting provider in Frankfurt, Germany, and your files (prescriptions, tests, scans and receipts) in a private, non-public file store with a cloud provider inside the European Union. Both providers hold recognised international security certifications, and data and files are encrypted at rest and in transit. Files open only through short-lived links after your access is checked, and every time a patient file or document is opened it is recorded in the audit log.

## Your consent
Health data is sensitive personal data under Egypt's Personal Data Protection Law (Law 151 of 2020). Because the servers are outside Egypt, when you create an account we ask for your explicit consent to the processing of your health data and to its transfer and storage outside Egypt, and we record when you gave it and which policy version you accepted.

## Retention
We keep your data while you use the service. When you ask for deletion we delete your data and keep only anonymised financial records, as the law requires.

## Your rights
You can access, correct, download (data and files) or delete your data from your account settings or by contacting us.

## Contact
For privacy questions, contact us on the clinic numbers shown on the Contact page.`,
  },
  "legal.terms": {
    ar: `## استخدام الموقع
هذا الموقع مخصص لحجز المواعيد مع د. محمد مغربي وإدارة حجوزاتك وملفاتك، ولا يقدم أي استشارة طبية.

## الحساب
أنت مسؤول عن صحة البيانات التي تدخلها وعن سرية كلمة المرور. يمكنك إضافة أكثر من مريض في حساب واحد (مثل طفل أو قريب مسن) بشرط أن تكون مخولًا بذلك.

## الحجز والدفع
يتأكد الحجز بعد نجاح الدفع أو مراجعة التحويل. الأسعار المعروضة وقت الحجز هي التي تُطبق على حجزك. تفاصيل الحجز والإلغاء والاسترداد في صفحة سياسة الحجز.

## سوء الاستخدام
يحق للعيادة إيقاف الحجز الأونلاين لأي حساب يسيء استخدام النظام، مثل حجز أماكن متكررة دون دفع.

## بياناتك
العيادة هي المسؤولة عن بياناتك. تُحفظ البيانات على خوادم في فرانكفورت بألمانيا لدى مزوّد يحمل شهادات أمان دولية، وتُشفَّر أثناء التخزين والنقل، ولا يراها إلا الطبيب والفريق المصرّح له. التفاصيل في سياسة الخصوصية.

## مزوّد التقنية
تقدّم النظامَ تقنيًا شركةٌ متخصصة نيابة عن العيادة. يقتصر دورها على تشغيل النظام وحفظ البيانات وتأمينها، ولا تقدّم أي خدمة طبية، ولا تتدخل في التشخيص أو العلاج أو في العلاقة بينك وبين العيادة، ولا تتحمل مسؤولية القرارات الطبية أو المواعيد أو المبالغ المدفوعة للعيادة. وفي كل الأحوال تقتصر مسؤوليتها على ما يفرضه القانون.

## التعديلات
قد نحدّث هذه الشروط من وقت لآخر، وتسري النسخة المنشورة على الموقع.`,
    en: `## Using the site
This site is for booking appointments with Dr. Mohamed Maghraby and managing your bookings and files. It gives no medical advice.

## Your account
You are responsible for the accuracy of the details you enter and for keeping your password secret. You can add more than one patient to one account (for example a child or an elderly relative) if you are authorised to do so.

## Booking and payment
A booking is confirmed once the payment succeeds or the transfer is checked. The price shown when you book is the price applied to your booking. Booking, cancellation and refund details are in the booking policy.

## Misuse
The clinic may stop online booking for any account that misuses the system, for example by repeatedly holding places without paying.

## Your data
The clinic is responsible for your data. It is kept on servers in Frankfurt, Germany, with a provider that holds international security certifications, encrypted at rest and in transit, and seen only by the doctor and the authorised team. Details are in the privacy policy.

## Technology provider
The system is provided technically by a specialist company on the clinic's behalf. Its role is limited to running the system and keeping the data safe. It provides no medical service, takes no part in diagnosis, treatment or your relationship with the clinic, and is not responsible for medical decisions, appointments or amounts paid to the clinic. In any case its liability is limited to what the law requires.

## Changes
We may update these terms from time to time; the version published on the site applies.`,
  },
  "legal.disclaimer": {
    ar: `## إخلاء المسؤولية الطبية
المحتوى المنشور في هذا الموقع، ومنه صفحات «أسئلة وإجابات» وفيديوهات الدكتور، محتوى توعوي عام. لا يُعد تشخيصًا ولا خطة علاج لحالتك، ولا يغني عن الكشف الطبي.

راجع الطبيب في كل ما يخص حالتك، ولا تعتمد على ما تقرؤه أو تشاهده هنا في أي قرار علاجي.

## في حالات الطوارئ
في حالة الطوارئ توجّه فورًا إلى أقرب مستشفى أو اتصل بالإسعاف على 123.`,
    en: `## Medical disclaimer
The content on this site, including the "Questions & answers" pages and the doctor's videos, is general awareness content. It is not a diagnosis or a treatment plan for your condition and does not replace a medical consultation.

See a doctor about anything that concerns your own condition, and do not base any treatment decision on what you read or watch here.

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
