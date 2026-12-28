import { Types } from "mongoose";
import { assertGroupsConsistent, priceSelections } from "../../src/modules/Product/selection";

/**
 * The one function that decides what a configured menu item costs. The cart
 * uses it to add a line and checkout uses it again to re-price, so every rule
 * about option groups is pinned here.
 */

const id = () => new Types.ObjectId();
const size = { _id: id(), name: "Size", minSelect: 1, maxSelect: 1, options: [
    { _id: id(), name: "Single", priceDelta: 0, available: true },
    { _id: id(), name: "Double", priceDelta: 60, available: true },
] };
const extras = { _id: id(), name: "Extras", minSelect: 0, maxSelect: 2, options: [
    { _id: id(), name: "Bacon", priceDelta: 35, available: true },
    { _id: id(), name: "Cheese", priceDelta: 20.5, available: true },
    { _id: id(), name: "Truffle", priceDelta: 90, available: false },
] };
const burger = { _id: id(), name: "Smash Burger", price: 185, optionGroups: [size, extras] };

const pick = (group: typeof size, ...indexes: number[]) => ({
    groupId: String(group._id),
    optionIds: indexes.map((i) => String(group.options[i]._id)),
});

describe("priceSelections", () => {
    it("adds every picked option's delta to the base price", () => {
        const priced = priceSelections(burger, [pick(size, 1), pick(extras, 0, 1)]);
        expect(priced.unitPrice).toBe(185 + 60 + 35 + 20.5);
        expect(priced.selections).toEqual([
            { groupId: String(size._id), groupName: "Size", groupNameAr: null, options: [{ optionId: String(size.options[1]._id), name: "Double", nameAr: null, priceDelta: 60 }] },
            {
                groupId: String(extras._id),
                groupName: "Extras",
                groupNameAr: null,
                options: [
                    { optionId: String(extras.options[0]._id), name: "Bacon", nameAr: null, priceDelta: 35 },
                    { optionId: String(extras.options[1]._id), name: "Cheese", nameAr: null, priceDelta: 20.5 },
                ],
            },
        ]);
    });

    it("prices a product without groups at its base price", () => {
        expect(priceSelections({ _id: id(), name: "Water", price: 10 }).unitPrice).toBe(10);
    });

    it("refuses a missing required group", () => {
        expect(() => priceSelections(burger, [])).toThrow(/Choose an option for "Size"/);
        expect(() => priceSelections(burger, [pick(extras, 0)])).toThrow(expect.objectContaining({ code: "INVALID_SELECTION", statusCode: 422 }));
    });

    it("refuses too many picks, duplicates, unknown groups and unknown options", () => {
        expect(() => priceSelections(burger, [pick(size, 0, 1)])).toThrow(/at most 1 option for "Size"/);
        expect(() => priceSelections(burger, [pick(size, 0), pick(extras, 0, 0)])).toThrow(/picked twice/);
        expect(() => priceSelections(burger, [pick(size, 0), pick(size, 1)])).toThrow(/sent twice/);
        expect(() => priceSelections(burger, [pick(size, 0), { groupId: String(id()), optionIds: [] }])).toThrow(/no such option group/);
        expect(() => priceSelections(burger, [{ groupId: String(size._id), optionIds: [String(id())] }])).toThrow(/no such option/);
    });

    it("refuses an option the vendor switched off", () => {
        expect(() => priceSelections(burger, [pick(size, 0), pick(extras, 2)])).toThrow(/"Truffle" is not available/);
    });

    it("gives equal picks the same key whatever order they were clicked in", () => {
        const a = priceSelections(burger, [pick(size, 0), pick(extras, 1, 0)]);
        const b = priceSelections(burger, [pick(extras, 0, 1), pick(size, 0)]);
        const c = priceSelections(burger, [pick(size, 1), pick(extras, 0, 1)]);
        expect(a.key).toBe(b.key);
        expect(a.key).not.toBe(c.key);
        expect(a.selections).toEqual(b.selections);
    });

    it("rounds to two decimals", () => {
        const odd = { _id: id(), name: "x", price: 0.1, optionGroups: [{ ...extras, minSelect: 1 }] };
        expect(priceSelections(odd, [pick(extras, 1)]).unitPrice).toBe(20.6);
    });
});

describe("assertGroupsConsistent", () => {
    const option = (name: string, available = true) => ({ name, available });

    it("accepts sensible groups", () => {
        expect(() => assertGroupsConsistent([{ name: "Size", minSelect: 1, maxSelect: 1, options: [option("S"), option("L")] }])).not.toThrow();
    });

    it("refuses minSelect above maxSelect", () => {
        expect(() => assertGroupsConsistent([{ name: "Size", minSelect: 2, maxSelect: 1, options: [option("S"), option("L")] }])).toThrow(/cannot exceed/);
    });

    it("refuses a required group with too few available options", () => {
        expect(() =>
            assertGroupsConsistent([{ name: "Sauce", minSelect: 2, maxSelect: 2, options: [option("Garlic"), option("BBQ", false)] }])
        ).toThrow(/requires 2 picks but offers 1/);
    });

    it("refuses the same option name twice in a group", () => {
        expect(() => assertGroupsConsistent([{ name: "Size", minSelect: 0, maxSelect: 1, options: [option("Large"), option("large ")] }])).toThrow(/twice/);
    });
});
