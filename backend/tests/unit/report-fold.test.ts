import { bucketOf, byPlace, countsAsRevenue, localDate, ReportOrder, series, summarise, topProducts } from "../../src/modules/Report/report.fold";

/** The report arithmetic, pinned on hand-made orders. */

let n = 0;
const order = (over: Partial<ReportOrder> = {}): ReportOrder => {
    n += 1;
    return {
        _id: `o${n}`,
        branchId: "b1",
        branchName: "Zamalek",
        restaurantId: "r1",
        restaurantName: "Nile",
        items: [{ productId: "p1", name: "Burger", quantity: 2, lineTotal: 200 }],
        totalBefore: 200,
        discount: 0,
        deliveryFee: 20,
        totalPrice: 220,
        paymentMethod: "cash",
        paymentStatus: "unpaid",
        orderStatus: "pending",
        createdAt: new Date("2026-03-01T10:00:00Z"),
        ...over,
    };
};

describe("countsAsRevenue", () => {
    it("counts cash orders even before the cash is collected, and paid card orders", () => {
        expect(countsAsRevenue({ orderStatus: "pending", paymentMethod: "cash", paymentStatus: "unpaid" })).toBe(true);
        expect(countsAsRevenue({ orderStatus: "delivered", paymentMethod: "card", paymentStatus: "paid" })).toBe(true);
    });

    it("never counts a cancelled order or an unpaid card checkout", () => {
        expect(countsAsRevenue({ orderStatus: "cancelled", paymentMethod: "cash", paymentStatus: "unpaid" })).toBe(false);
        expect(countsAsRevenue({ orderStatus: "cancelled", paymentMethod: "card", paymentStatus: "refunded" })).toBe(false);
        expect(countsAsRevenue({ orderStatus: "pending", paymentMethod: "card", paymentStatus: "unpaid" })).toBe(false);
    });
});

describe("summarise", () => {
    it("adds up revenue, item sales, fees and discounts over counted orders only", () => {
        const s = summarise([
            order({ totalBefore: 200, discount: 20, deliveryFee: 20, totalPrice: 200 }),
            order({ paymentMethod: "card", paymentStatus: "paid", orderStatus: "delivered", totalPrice: 220 }),
            order({ orderStatus: "cancelled", totalPrice: 999 }),
            order({ paymentMethod: "card", paymentStatus: "unpaid", totalPrice: 555 }),
        ]);
        expect(s).toMatchObject({
            orders: 3,
            revenue: 420,
            itemSales: 380,
            deliveryFees: 40,
            discounts: 20,
            averageOrderValue: 210,
            cancelled: 1,
            cancellationRate: 0.333,
            byPaymentMethod: { cash: { orders: 1, revenue: 200 }, card: { orders: 1, revenue: 220 } },
        });
        expect(s.byStatus).toEqual({ pending: 1, processing: 0, ready: 0, out_for_delivery: 0, delivered: 1, cancelled: 1 });
    });

    it("is all zeros for no orders", () => {
        expect(summarise([])).toMatchObject({ orders: 0, revenue: 0, averageOrderValue: 0, cancellationRate: 0 });
    });
});

describe("series", () => {
    it("buckets by LOCAL day and keeps empty days as zeros", () => {
        // 23:30 UTC on the 1st is already the 2nd in Cairo (UTC+2 in March).
        const points = series(
            [order({ createdAt: new Date("2026-03-01T23:30:00Z") }), order({ createdAt: new Date("2026-03-03T09:00:00Z"), orderStatus: "cancelled" })],
            new Date("2026-03-01T00:00:00Z"),
            new Date("2026-03-03T12:00:00Z"),
            "Africa/Cairo",
            "day"
        );
        expect(points).toEqual([
            { period: "2026-03-01", orders: 0, revenue: 0, cancelled: 0 },
            { period: "2026-03-02", orders: 1, revenue: 220, cancelled: 0 },
            { period: "2026-03-03", orders: 1, revenue: 0, cancelled: 1 },
        ]);
    });

    it("weeks start on Monday, months on the 1st", () => {
        expect(bucketOf("2026-03-04", "week")).toBe("2026-03-02"); // a Wednesday
        expect(bucketOf("2026-03-01", "week")).toBe("2026-02-23"); // a Sunday
        expect(bucketOf("2026-03-19", "month")).toBe("2026-03-01");
        expect(localDate(new Date("2026-03-01T22:30:00Z"), "UTC")).toBe("2026-03-01");
    });
});

describe("topProducts and byPlace", () => {
    it("ranks by quantity then revenue, counting each order once per product", () => {
        const top = topProducts(
            [
                order({ items: [{ productId: "p1", name: "Burger", quantity: 1, lineTotal: 100 }, { productId: "p1", name: "Burger", quantity: 2, lineTotal: 240 }] }),
                order({ items: [{ productId: "p2", name: "Fries", quantity: 3, lineTotal: 90 }] }),
                order({ items: [{ productId: "p3", name: "Cola", quantity: 9, lineTotal: 90 }], orderStatus: "cancelled" }),
            ],
            5
        );
        expect(top).toEqual([
            { productId: "p1", name: "Burger", quantity: 3, revenue: 340, orders: 1 },
            { productId: "p2", name: "Fries", quantity: 3, revenue: 90, orders: 1 },
        ]);
    });

    it("groups by branch or restaurant, highest revenue first", () => {
        const places = byPlace(
            [order(), order({ branchId: "b2", branchName: "Maadi", totalPrice: 500 }), order({ branchId: "b2", branchName: "Maadi", orderStatus: "cancelled" })],
            "branch"
        );
        expect(places).toEqual([
            { _id: "b2", name: "Maadi", orders: 2, revenue: 500, cancelled: 1 },
            { _id: "b1", name: "Zamalek", orders: 1, revenue: 220, cancelled: 0 },
        ]);
    });
});
