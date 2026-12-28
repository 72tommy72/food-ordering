import { deliveryEntries, DeliveredOrder, splitOrder } from "../../src/modules/Finance/finance.split";
import { balancesOf, outstandingOf, statusOf, summariseSettled, totalsOf } from "../../src/modules/Finance/finance.fold";

/** The money rules, pinned on hand-made numbers. */

describe("splitOrder", () => {
    it("takes commission on the items only, never on delivery or the tip", () => {
        expect(splitOrder({ totalBefore: 200, discount: 0, deliveryFee: 25 }, 0.15, null)).toEqual({
            rate: 0.15,
            base: 200,
            amount: 30,
            restaurantFundedDiscount: 0,
            platformFundedDiscount: 0,
            vendorEarnings: 170,
            platformEarnings: 55,
        });
    });

    it("a restaurant's own coupon comes out of the restaurant's share, and is not commissioned", () => {
        const split = splitOrder({ totalBefore: 200, discount: 20, deliveryFee: 25 }, 0.1, "restaurant");
        expect(split).toMatchObject({ base: 180, amount: 18, vendorEarnings: 162, restaurantFundedDiscount: 20, platformFundedDiscount: 0, platformEarnings: 43 });
    });

    it("a platform coupon comes out of the platform's share; the restaurant is paid on the full items", () => {
        const split = splitOrder({ totalBefore: 200, discount: 20, deliveryFee: 25 }, 0.1, "platform");
        expect(split).toMatchObject({ base: 200, amount: 20, vendorEarnings: 180, restaurantFundedDiscount: 0, platformFundedDiscount: 20, platformEarnings: 25 });
    });

    it("always adds back up to what the customer paid, tip aside", () => {
        for (const [totalBefore, discount, deliveryFee, rate, fundedBy] of [
            [333.33, 33.33, 17.5, 0.137, "platform"],
            [99.99, 10, 0, 0.5, "restaurant"],
            [12.34, 0, 5.55, 0, null],
            [1000, 1000, 30, 0.2, "platform"],
        ] as const) {
            const s = splitOrder({ totalBefore, discount, deliveryFee }, rate, fundedBy);
            expect(Math.abs(s.vendorEarnings + s.platformEarnings - (totalBefore - discount + deliveryFee))).toBeLessThan(0.011);
        }
    });

    it("a platform coupon bigger than delivery plus commission leaves the platform out of pocket - negative, not hidden", () => {
        expect(splitOrder({ totalBefore: 100, discount: 50, deliveryFee: 10 }, 0.1, "platform").platformEarnings).toBe(-30);
    });
});

describe("deliveryEntries", () => {
    const base = (over: Partial<DeliveredOrder> = {}): DeliveredOrder => ({
        _id: "o1",
        restaurantId: "r1",
        totalPrice: 240,
        tip: 15,
        paymentMethod: "cash",
        fulfillment: "delivery",
        delivery: { driverId: "d1" },
        commission: splitOrder({ totalBefore: 200, discount: 0, deliveryFee: 25 }, 0.15, null),
        ...over,
    });

    it("a cash delivery: the restaurant earns, the driver holds the cash and keeps the tip", () => {
        expect(deliveryEntries(base())).toEqual([
            { party: "restaurant", partyId: "r1", orderId: "o1", type: "earning", amount: 170, key: "o1:restaurant:earning" },
            { party: "driver", partyId: "d1", orderId: "o1", type: "cash_collected", amount: -240, key: "o1:driver:cash" },
            { party: "driver", partyId: "d1", orderId: "o1", type: "tip", amount: 15, key: "o1:driver:tip" },
        ]);
    });

    it("a card delivery: no cash entry; the platform owes the driver the tip", () => {
        expect(deliveryEntries(base({ paymentMethod: "card" })).map((e) => `${e.party}:${e.type}:${e.amount}`)).toEqual(["restaurant:earning:170", "driver:tip:15"]);
    });

    it("a pickup, or a delivery without a platform driver: the restaurant holds the cash", () => {
        const pickup = deliveryEntries(base({ fulfillment: "pickup", tip: 0, totalPrice: 200, delivery: null }));
        expect(pickup.map((e) => `${e.party}:${e.type}:${e.amount}`)).toEqual(["restaurant:earning:170", "restaurant:cash_collected:-200"]);
        const ownRider = deliveryEntries(base({ delivery: null }));
        expect(ownRider.map((e) => `${e.party}:${e.type}:${e.amount}`)).toEqual(["restaurant:earning:170", "restaurant:cash_collected:-240", "restaurant:tip:15"]);
    });

    it("keys are stable per order, so booking twice is refused by the unique key", () => {
        expect(deliveryEntries(base()).map((e) => e.key)).toEqual(deliveryEntries(base()).map((e) => e.key));
    });
});

describe("balances", () => {
    const at = new Date("2026-03-01T10:00:00Z");
    const later = new Date("2026-03-02T10:00:00Z");

    it("folds signed entries into a balance and a status per party", () => {
        const balances = balancesOf([
            { partyId: "d1", type: "cash_collected", amount: -240, at },
            { partyId: "d1", type: "tip", amount: 15, at },
            { partyId: "d1", type: "collection", amount: 200, at: later },
            { partyId: "r1", type: "earning", amount: 170, at },
            { partyId: "r1", type: "payout", amount: -170, at: later },
        ]);
        expect(balances.get("d1")).toMatchObject({ balance: -25, status: "receivable", cashCollected: 240, tips: 15, collections: 200, entries: 3, lastEntryAt: later });
        expect(balances.get("r1")).toMatchObject({ balance: 0, status: "settled", earnings: 170, payouts: 170 });
    });

    it("sums what is owed each way, and totals a range", () => {
        expect(outstandingOf([{ balance: 10.1 }, { balance: -3 }, { balance: 0 }, { balance: 5.2 }, { balance: -0.5 }])).toEqual({ payable: 15.3, receivable: 3.5 });
        expect(totalsOf([{ partyId: "x", type: "payout", amount: -50, at }])).toMatchObject({ payouts: 50, net: -50, entries: 1 });
        expect([statusOf(1), statusOf(-1), statusOf(0)]).toEqual(["payable", "receivable", "settled"]);
    });
});

describe("summariseSettled", () => {
    it("adds up the platform's side; an order without a split is all the restaurant's", () => {
        const s = summariseSettled([
            { totalBefore: 200, discount: 0, deliveryFee: 25, tip: 15, totalPrice: 240, paymentMethod: "cash", commission: splitOrder({ totalBefore: 200, discount: 0, deliveryFee: 25 }, 0.15, null) },
            { totalBefore: 200, discount: 20, deliveryFee: 25, tip: 0, totalPrice: 205, paymentMethod: "card", commission: splitOrder({ totalBefore: 200, discount: 20, deliveryFee: 25 }, 0.1, "platform") },
            { totalBefore: 50, discount: 5, deliveryFee: 0, totalPrice: 45, paymentMethod: "cash" },
        ]);
        expect(s).toEqual({
            orders: 3,
            gross: 490,
            itemSales: 425,
            commission: 50,
            vendorEarnings: 395,
            deliveryFees: 50,
            platformFundedDiscounts: 20,
            restaurantFundedDiscounts: 5,
            tips: 15,
            platformEarnings: 80,
            driverPay: 0,
            platformNet: 80,
            cashOrders: 2,
            cashTaken: 285,
            walletUsed: 0,
        });
        // What customers paid = what restaurants earned + what the platform kept + tips (the legacy order: its 45).
        expect(s.vendorEarnings + s.platformEarnings + s.tips).toBe(s.gross);
    });

    it("the wallet part is never cash; driver pay comes out of the platform's side", () => {
        const s = summariseSettled([
            { totalBefore: 200, discount: 0, deliveryFee: 25, tip: 0, totalPrice: 225, walletApplied: 60, driverPaid: 20, paymentMethod: "cash", commission: splitOrder({ totalBefore: 200, discount: 0, deliveryFee: 25 }, 0.1, null) },
        ]);
        expect(s).toMatchObject({ gross: 225, cashTaken: 165, walletUsed: 60, platformEarnings: 45, driverPay: 20, platformNet: 25 });
    });
});

describe("deliveryEntries - wallet and driver pay", () => {
    const order = {
        _id: "o2",
        restaurantId: "r1",
        totalPrice: 225,
        walletApplied: 225,
        tip: 0,
        paymentMethod: "cash" as const,
        fulfillment: "delivery" as const,
        delivery: { driverId: "d1" },
        driverPay: { amount: 18 },
        commission: splitOrder({ totalBefore: 200, discount: 0, deliveryFee: 25 }, 0.15, null),
    };

    it("a wallet-paid cash order books no cash; the driver who carried it earns the pay frozen on the order", () => {
        expect(deliveryEntries(order).map((e) => `${e.party}:${e.type}:${e.amount}`)).toEqual(["restaurant:earning:170", "driver:delivery_pay:18"]);
        expect(deliveryEntries({ ...order, walletApplied: 25 }).map((e) => `${e.party}:${e.type}:${e.amount}`)).toContain("driver:cash_collected:-200");
    });

    it("no driver carried it: no pay", () => {
        expect(deliveryEntries({ ...order, delivery: null }).some((e) => e.type === "delivery_pay")).toBe(false);
    });
});
