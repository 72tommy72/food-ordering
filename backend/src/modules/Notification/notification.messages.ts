import type { Language } from "../../common/i18n/arabic";

/**
 * Every message the platform writes to a person, in English and Arabic. A
 * notification is written once per recipient, in that recipient's language
 * (`language` on the account), and pushed in the same words.
 *
 * Names are passed in both languages; the Arabic message uses the Arabic name
 * when the restaurant has one and falls back to the English name otherwise.
 */

export interface Text {
    title: string;
    body: string;
}

/** A message that is written when its recipient's language is known. */
export type Localized = (language: Language) => Text;

export interface Named {
    en: string;
    ar?: string | null;
}

const name = (n: Named, language: Language): string => (language === "ar" && n.ar ? n.ar : n.en);

const pick = (en: Text, ar: Text): Localized => (language) => (language === "ar" ? ar : en);

export interface OrderContext {
    number: string;
    restaurant: Named;
    branch: Named;
    items: number;
    total: number;
    /** What is charged or collected: the total less the wallet part. */
    due?: number;
    /** A split card order: the part collected in cash at the hand-over. */
    cashPart?: number;
    currency: string;
    paymentMethod: "cash" | "card";
    fulfillment?: "delivery" | "pickup";
    driverName?: string;
    zoneName?: string;
    reason?: string;
    refund?: { amount: number; status: "pending" | "succeeded" | "failed" };
    cancelledBy?: string;
}

const where = (o: OrderContext, l: Language) => `${name(o.restaurant, l)} - ${name(o.branch, l)}`;

/** Reasons the platform itself writes, and how they read in Arabic. */
export const SYSTEM_REASONS = {
    notAccepted: "The restaurant did not accept the order in time",
} as const;
const SYSTEM_REASONS_AR: Record<string, string> = {
    [SYSTEM_REASONS.notAccepted]: "المطعم ماقبلش الطلب في الوقت المحدد",
};
const reasonIn = (reason: string, l: Language) => (l === "ar" ? SYSTEM_REASONS_AR[reason] ?? reason : reason);

/** How the money comes in, as the restaurant needs to hear it: what to collect, if anything. */
function howPaid(o: OrderContext, l: Language): string {
    const due = o.due ?? o.total;
    const counter = o.fulfillment === "pickup";
    if (o.paymentMethod === "card" && o.cashPart && o.cashPart > 0) {
        return l === "ar" ? `جزء مدفوع بالكارت - حصّل ${o.cashPart} ${o.currency} كاش` : `part paid by card - collect ${o.cashPart} ${o.currency} in cash`;
    }
    if (o.paymentMethod === "card") return l === "ar" ? "مدفوع بالكارت" : "paid by card";
    if (due <= 0) return l === "ar" ? "مدفوع بالكامل من المحفظة - مفيش تحصيل" : "fully paid from the wallet - nothing to collect";
    if (due < o.total) {
        const wallet = Math.round((o.total - due) * 100) / 100;
        return l === "ar" ? `حصّل ${due} ${o.currency} كاش (${wallet} اتدفعوا من المحفظة)` : `collect ${due} ${o.currency} in cash (${wallet} paid from the wallet)`;
    }
    if (l === "ar") return counter ? "دفع كاش في الفرع" : "دفع كاش عند الاستلام";
    return counter ? "cash at the counter" : "cash on delivery";
}

const ROLE_AR: Record<string, string> = { customer: "العميل", vendor: "المطعم", driver: "السائق", admin: "إدارة المنصة", system: "المنصة" };

export const orderMessages = {
    placed: (o: OrderContext): Localized => (l) =>
        l === "ar"
            ? { title: `تم استلام طلبك #${o.number}`, body: `${name(o.restaurant, l)} استلم طلبك وهيأكده خلال لحظات.` }
            : { title: `Order #${o.number} placed`, body: `${o.restaurant.en} has your order and will confirm it shortly.` },

    changedForRestaurant: (o: OrderContext): Localized => (l) =>
        l === "ar"
            ? { title: `الطلب #${o.number} اتعدّل`, body: `العميل غيّر الطلب قبل ما يتأكد: ${o.items} ${o.items === 1 ? "صنف" : "أصناف"}، ${o.total} ${o.currency}، ${howPaid(o, l)}. راجعه قبل التأكيد.` }
            : { title: `Order #${o.number} was changed`, body: `The customer changed it before you accepted: ${o.items} item${o.items === 1 ? "" : "s"}, ${o.total} ${o.currency}, ${howPaid(o, l)}. Check it before accepting.` },

    newForRestaurant: (o: OrderContext): Localized => (l) =>
        l === "ar"
            ? {
                  title: `طلب جديد #${o.number} - ${name(o.branch, l)}`,
                  body: `${o.items} ${o.items === 1 ? "صنف" : "أصناف"}، ${o.total} ${o.currency}، ${howPaid(o, l)}.`,
              }
            : {
                  title: `New order #${o.number} - ${o.branch.en}`,
                  body: `${o.items} item${o.items === 1 ? "" : "s"}, ${o.total} ${o.currency}, ${howPaid(o, l)}.`,
              },

    accepted: (o: OrderContext): Localized => (l) =>
        l === "ar"
            ? { title: `تم تأكيد طلبك #${o.number}`, body: `${name(o.restaurant, l)} بيحضّر طلبك دلوقتي.` }
            : { title: `Order #${o.number} accepted`, body: `${o.restaurant.en} is preparing your order.` },

    readyToCollect: (o: OrderContext): Localized => (l) =>
        l === "ar"
            ? { title: `طلبك #${o.number} جاهز للاستلام`, body: `طلبك مستنيك في ${where(o, l)}.` }
            : { title: `Order #${o.number} is ready to collect`, body: `Your order is waiting for you at ${where(o, l)}.` },

    readyForDriver: (o: OrderContext): Localized => (l) =>
        l === "ar"
            ? { title: `الطلب #${o.number} جاهز`, body: `استلمه من ${where(o, l)}.` }
            : { title: `Order #${o.number} is ready`, body: `Collect it from ${where(o, l)}.` },

    onTheWay: (o: OrderContext): Localized => (l) =>
        l === "ar"
            ? { title: `طلبك #${o.number} في الطريق`, body: o.driverName ? `${o.driverName} جايبلك الطلب.` : "طلبك خرج من المطعم." }
            : { title: `Order #${o.number} is on the way`, body: o.driverName ? `${o.driverName} is bringing it to you.` : "Your order has left the restaurant." },

    delivered: (o: OrderContext, pickup: boolean): Localized => (l) =>
        l === "ar"
            ? { title: pickup ? `تم استلام الطلب #${o.number}` : `تم توصيل طلبك #${o.number}`, body: "بالهنا والشفا! تقدر تقيّم الأكل من سجل طلباتك." }
            : { title: pickup ? `Order #${o.number} collected` : `Order #${o.number} delivered`, body: "Enjoy your meal! You can rate what you ordered from your order history." },

    cancelledForCustomer: (o: OrderContext): Localized => (l) => {
        if (l === "ar") {
            const reason = o.reason ? ` السبب: ${reasonIn(o.reason, l)}.` : "";
            const refund = o.refund ? ` مبلغ ${o.refund.amount} ${o.currency} ${o.refund.status === "succeeded" ? "في طريقه ليك" : "جاري استرداده"}.` : "";
            return { title: `تم إلغاء طلبك #${o.number}`, body: `للأسف طلبك اتلغى.${reason}${refund}`.trim() };
        }
        const reason = o.reason ? ` Reason: ${o.reason}.` : "";
        const refund = o.refund ? ` A refund of ${o.refund.amount} ${o.currency} is ${o.refund.status === "succeeded" ? "on its way" : "being processed"}.` : "";
        return { title: `Order #${o.number} was cancelled`, body: `We're sorry - your order was cancelled.${reason}${refund}`.trim() };
    },

    cancelledForRestaurant: (o: OrderContext): Localized => (l) =>
        l === "ar"
            ? { title: `تم إلغاء الطلب #${o.number}`, body: `ألغاه ${ROLE_AR[o.cancelledBy ?? "system"] ?? "المنصة"}.${o.reason ? ` السبب: ${reasonIn(o.reason, l)}.` : ""}` }
            : { title: `Order #${o.number} cancelled`, body: `Cancelled by the ${o.cancelledBy ?? "platform"}.${o.reason ? ` Reason: ${o.reason}.` : ""}` },

    cancelledForDriver: (o: OrderContext): Localized =>
        pick(
            { title: `Delivery #${o.number} cancelled`, body: "You no longer need to deliver this order." },
            { title: `تم إلغاء التوصيلة #${o.number}`, body: "مش محتاج توصّل الطلب ده خلاص." }
        ),

    takenByOthers: (o: OrderContext): Localized =>
        pick(
            { title: `Delivery #${o.number} was taken`, body: "Another driver took the last place on this delivery - you can ignore it." },
            { title: `التوصيلة #${o.number} اتاخدت`, body: "سواق تاني خد آخر مكان في التوصيلة دي - مش محتاج تعمل حاجة." }
        ),

    assignedToDriver: (o: OrderContext): Localized => (l) =>
        l === "ar"
            ? { title: `توصيلة جديدة #${o.number}`, body: `استلم من ${where(o, l)}، ووصّل إلى ${o.zoneName ?? "العميل"}.` }
            : { title: `New delivery #${o.number}`, body: `Pick up from ${where(o, l)}, deliver to ${o.zoneName ?? "the customer"}.` },

    driverAssigned: (o: OrderContext): Localized => (l) =>
        l === "ar"
            ? { title: `تم تعيين سائق لطلبك #${o.number}`, body: `${o.driverName ?? "السائق"} هيوصّلك الطلب.` }
            : { title: `A driver is assigned to order #${o.number}`, body: `${o.driverName ?? "A driver"} will deliver your order.` },

    scheduledReminder: (o: OrderContext, dueAt: Date, timeZone: string): Localized => (l) => {
        const time = dueAt.toLocaleTimeString(l === "ar" ? "ar-EG" : "en-GB", { timeZone, hour: "2-digit", minute: "2-digit" });
        return l === "ar"
            ? { title: `ابدأ تحضير الطلب المجدول #${o.number}`, body: `العميل عايزه الساعة ${time} - ${name(o.branch, l)}.` }
            : { title: `Start on scheduled order #${o.number}`, body: `It is wanted at ${time} - ${o.branch.en}.` };
    },

    driverDeclined: (number: string, driverName: string, redispatching: boolean): Localized => (l) =>
        l === "ar"
            ? { title: `السائق اعتذر عن الطلب #${number}`, body: `${driverName} مش هيقدر يوصّل الطلب. ${redispatching ? "بندوّر على سائق تاني." : "اختار سائق تاني."}` }
            : { title: `Driver declined order #${number}`, body: `${driverName} cannot take this delivery. ${redispatching ? "Looking for another driver." : "Please assign another driver."}` },

    rated: (number: string, stars: number, comment: string | undefined): Localized => (l) =>
        l === "ar"
            ? { title: `تقييم جديد ${stars}★ للطلب #${number}`, body: comment ? `"${comment}"` : "العميل قيّم الطلب من غير تعليق." }
            : { title: `New ${stars}★ rating for order #${number}`, body: comment ? `"${comment}"` : "The customer rated the order without a comment." },

    handedOverWithoutDriver: (number: string): Localized =>
        pick(
            { title: `Order #${number} handed over by the restaurant`, body: "The restaurant delivered this order itself - you no longer need to." },
            { title: `المطعم سلّم الطلب #${number} بنفسه`, body: "مش محتاج توصّل الطلب ده خلاص." }
        ),

    unassignedFromDriver: (number: string): Localized =>
        pick(
            { title: `Delivery #${number} reassigned`, body: "You no longer need to deliver this order." },
            { title: `التوصيلة #${number} اتنقلت لسائق تاني`, body: "مش محتاج توصّل الطلب ده خلاص." }
        ),
};

export const financeMessages = {
    payout: (amount: number, currency: string, to: Named | null, reference?: string): Localized => (l) =>
        l === "ar"
            ? {
                  title: `تم تحويل ${amount} ${currency}`,
                  body: `حوّلنا ${amount} ${currency} ${to ? `لـ ${name(to, l)}` : "ليك"}${reference ? ` (مرجع ${reference})` : ""}.`,
              }
            : { title: `Payout of ${amount} ${currency} sent`, body: `We sent ${amount} ${currency} to ${to ? to.en : "you"}${reference ? ` (reference ${reference})` : ""}.` },

    collection: (amount: number, currency: string, reference?: string): Localized => (l) =>
        l === "ar"
            ? { title: `استلمنا منك ${amount} ${currency}`, body: `تم تسجيل استلام ${amount} ${currency}${reference ? ` (مرجع ${reference})` : ""}. شكرًا.` }
            : { title: `Received ${amount} ${currency} from you`, body: `${amount} ${currency} was recorded as handed in${reference ? ` (reference ${reference})` : ""}. Thank you.` },
};

export const walletMessages = {
    referralReward: (amount: number, currency: string, asInviter: boolean): Localized =>
        asInviter
            ? pick(
                  { title: `${amount} ${currency} for inviting a friend`, body: `A friend you invited received their first order - ${amount} ${currency} is in your wallet.` },
                  { title: `${amount} ${currency} عشان عزمت صاحبك`, body: `صاحبك اللي عزمته استلم أول طلب له - ضفنا ${amount} ${currency} لمحفظتك.` }
              )
            : pick(
                  { title: `Welcome gift: ${amount} ${currency}`, body: `Your first order arrived - ${amount} ${currency} from your invitation is in your wallet.` },
                  { title: `هدية ترحيب: ${amount} ${currency}`, body: `أول طلب ليك وصل - ضفنا ${amount} ${currency} من الدعوة لمحفظتك.` }
              ),

    credited: (amount: number, currency: string): Localized =>
        pick(
            { title: `${amount} ${currency} added to your wallet`, body: `You can use it on your next order.` },
            { title: `اتضاف ${amount} ${currency} لمحفظتك`, body: "تقدر تستخدمه في طلبك الجاي." }
        ),

    pointsCredited: (points: number): Localized =>
        pick({ title: `${points} points added`, body: "Loyalty points were added to your account." }, { title: `اتضاف ${points} نقطة`, body: "ضفنا نقاط ولاء لحسابك." }),

    issueCredit: (number: string, amount: number, currency: string): Localized =>
        pick(
            { title: `${amount} ${currency} credited for order #${number}`, body: "Sorry about the problem with your order - the credit is in your wallet." },
            { title: `اتضاف ${amount} ${currency} لمحفظتك عن الطلب #${number}`, body: "آسفين على المشكلة في طلبك - المبلغ في محفظتك." }
        ),
};

const ISSUE_CATEGORY_TEXT: Record<string, { en: string; ar: string }> = {
    missing_item: { en: "something missing", ar: "صنف ناقص" },
    wrong_item: { en: "a wrong item", ar: "صنف غلط" },
    quality: { en: "the food quality", ar: "جودة الأكل" },
    late: { en: "a late delivery", ar: "تأخير في التوصيل" },
    damaged: { en: "a damaged order", ar: "طلب متضرر" },
    driver: { en: "the driver", ar: "السائق" },
    payment: { en: "the payment", ar: "الدفع" },
    other: { en: "a problem", ar: "مشكلة" },
};
const categoryIn = (category: string, l: Language) => (ISSUE_CATEGORY_TEXT[category] ?? ISSUE_CATEGORY_TEXT.other)[l === "ar" ? "ar" : "en"];

export const issueMessages = {
    /** To the restaurant. */
    reported: (number: string, category: string): Localized => (l) =>
        l === "ar"
            ? { title: `شكوى على الطلب #${number}`, body: `العميل بلّغ عن ${categoryIn(category, l)}. رد عليه من صفحة الشكاوى.` }
            : { title: `Complaint on order #${number}`, body: `The customer reported ${categoryIn(category, l)}. Reply from the complaints screen.` },

    /** To the other side of the thread. */
    replied: (number: string, fromRole: string): Localized => (l) =>
        l === "ar"
            ? { title: `رد جديد على شكوى الطلب #${number}`, body: `${ROLE_AR[fromRole] ?? fromRole} رد على الشكوى.` }
            : { title: `New reply on the complaint about order #${number}`, body: `${fromRole === "admin" ? "Support" : fromRole === "vendor" ? "The restaurant" : "The customer"} replied.` },

    /** To the customer. */
    resolved: (number: string, type: string, amount: number, currency: string): Localized => (l) => {
        if (l === "ar") {
            const what = type === "wallet_credit" ? `ضفنا ${amount} ${currency} لمحفظتك.` : type === "card_refund" ? `هنرجّع ${amount} ${currency} على كارتك.` : "تم التعامل مع الشكوى.";
            return { title: `شكوى الطلب #${number} اتحلّت`, body: what };
        }
        const what = type === "wallet_credit" ? `${amount} ${currency} is in your wallet.` : type === "card_refund" ? `${amount} ${currency} is on its way back to your card.` : "Your complaint has been dealt with.";
        return { title: `Complaint on order #${number} resolved`, body: what };
    },

    /** To the customer. */
    rejected: (number: string): Localized =>
        pick(
            { title: `Complaint on order #${number} closed`, body: "We looked into it and could not offer a refund. See the reply for details." },
            { title: `شكوى الطلب #${number} اتقفلت`, body: "راجعنا الشكوى ومقدرناش نعمل استرجاع. التفاصيل في الرد." }
        ),

    /** To the customer, when the card refund failed at the bank. */
    refundFailed: (number: string): Localized =>
        pick(
            { title: `Refund for order #${number} did not go through`, body: "Your bank refused the refund. Support will settle it another way." },
            { title: `الاسترجاع للطلب #${number} ماتمش`, body: "البنك رفض الاسترجاع. خدمة العملاء هتحلها بطريقة تانية." }
        ),

    /** To the restaurant, when the cost is charged to it. */
    charged: (number: string, amount: number, currency: string): Localized =>
        pick(
            { title: `${amount} ${currency} charged for order #${number}`, body: "A customer complaint was resolved at the restaurant's cost - see your statement." },
            { title: `اتخصم ${amount} ${currency} عن الطلب #${number}`, body: "شكوى عميل اتحلّت على حساب المطعم - راجع كشف الحساب." }
        ),
};

export const teamMessages = {
    /** To whoever sent the invitation. */
    joined: (person: string, restaurant: Named, asOwner: boolean): Localized => (l) =>
        l === "ar"
            ? { title: asOwner ? `${person} استلم إدارة ${name(restaurant, l)}` : `${person} انضم لفريق ${name(restaurant, l)}`, body: asOwner ? "قبل الدعوة وبقى مالك المطعم." : "قبل الدعوة وبقى يقدر يدير الطلبات والمنيو." }
            : { title: asOwner ? `${person} now runs ${restaurant.en}` : `${person} joined ${restaurant.en}`, body: asOwner ? "They accepted the invitation and own the restaurant now." : "They accepted the invitation and can now run orders and the menu." },

    /** To a staff member taken off a team (not when they leave themselves). */
    removed: (restaurant: Named): Localized => (l) =>
        l === "ar"
            ? { title: `اتشلت من فريق ${name(restaurant, l)}`, body: "مبقتش تقدر توصل لطلبات المطعم ده." }
            : { title: `You were removed from ${restaurant.en}`, body: "You no longer have access to this restaurant's orders." },

    /** To the owner, when a staff member leaves on their own. */
    left: (person: string, restaurant: Named): Localized => (l) =>
        l === "ar" ? { title: `${person} ساب فريق ${name(restaurant, l)}`, body: "مبقاش يقدر يوصل لطلبات المطعم." } : { title: `${person} left ${restaurant.en}`, body: "They no longer have access to the restaurant's orders." },
};

export const chatMessages = {
    /** To the other side of an order's chat. The text is cut to fit a notification. */
    received: (number: string, fromRole: "customer" | "driver", text: string): Localized => (l) => {
        const body = text.length > 120 ? `${text.slice(0, 117)}...` : text;
        if (l === "ar") return { title: fromRole === "driver" ? `رسالة من السائق - الطلب #${number}` : `رسالة من العميل - الطلب #${number}`, body };
        return { title: fromRole === "driver" ? `Message from your driver - order #${number}` : `Message from the customer - order #${number}`, body };
    },
};

export const tipMessages = {
    /** To whoever delivered the order. */
    received: (number: string, amount: number, currency: string): Localized =>
        pick(
            { title: `A tip of ${amount} ${currency}`, body: `The customer of order #${number} sent you a tip. Thank you for the great delivery!` },
            { title: `تيب ${amount} ${currency}`, body: `عميل الطلب #${number} بعتلك تيب. شكرًا على التوصيل الحلو!` }
        ),
};

export const refundMessages = {
    /** To the customer. */
    toCard: (number: string, amount: number, currency: string): Localized =>
        pick(
            { title: `${amount} ${currency} refunded for order #${number}`, body: "It is on its way back to your card; banks take a few days to show it." },
            { title: `رجّعنا ${amount} ${currency} عن الطلب #${number}`, body: "المبلغ راجع على كارتك؛ البنك بياخد كام يوم عشان يظهر." }
        ),

    /** To the restaurant's owner, when the refund is charged to the restaurant. */
    charged: (number: string, amount: number, currency: string): Localized =>
        pick(
            { title: `${amount} ${currency} charged for order #${number}`, body: "Part of the order was refunded to the customer at the restaurant's cost - see your statement." },
            { title: `اتخصم ${amount} ${currency} عن الطلب #${number}`, body: "جزء من الطلب اترجّع للعميل على حساب المطعم - راجع كشف الحساب." }
        ),
};
