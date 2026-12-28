import { compile, containsPattern, prefixPattern, termPattern, textCondition } from "../../src/modules/Search/search.query";
import { arabicValue, foldArabic, hasArabic } from "../../src/common/i18n/arabic";

/** Arabic text: folding, and search that finds a word however it was spelled. */

describe("folding Arabic", () => {
    it("drops harakat and tatweel and folds the letters people type interchangeably", () => {
        expect(foldArabic("الْبِيـتزا")).toBe("البيتزا");
        expect(foldArabic("أكلة إيطالية")).toBe("اكله ايطاليه");
        expect(foldArabic("مستشفى")).toBe("مستشفي");
        expect(hasArabic("Pizza بيتزا")).toBe(true);
        expect(hasArabic("Pizza")).toBe(false);
    });

    it("an empty Arabic field means none", () => {
        expect(arabicValue("  ")).toBeNull();
        expect(arabicValue(null)).toBeNull();
        expect(arabicValue(" برجر ")).toBe("برجر");
    });
});

describe("searching Arabic", () => {
    const matches = (pattern: ReturnType<typeof termPattern>, text: string) => compile(pattern).test(text);

    it("finds a term inside a name, with or without marks, whichever alef, yeh or teh marbuta was used", () => {
        const pizza = termPattern("بيتزا");
        expect(matches(pizza, "البيتزا الإيطالية")).toBe(true);
        expect(matches(pizza, "بِيتْزا")).toBe(true);
        expect(matches(pizza, "بيـتزا")).toBe(true);
        expect(matches(termPattern("بيتزه"), "بيتزة")).toBe(true);
        expect(matches(termPattern("اكلة"), "أكلة شعبية")).toBe(true);
        expect(matches(termPattern("مشوى"), "مشوي")).toBe(true);
        expect(matches(pizza, "برجر")).toBe(false);
    });

    it("prefix suggestions and plain contains work the same way", () => {
        expect(compile(prefixPattern("مشو")).test("مشويات")).toBe(true);
        expect(compile(prefixPattern("مشو")).test("لحم مشوي")).toBe(false);
        expect(compile(containsPattern("كشرى")).test("كشري أبو طارق")).toBe(true);
    });

    it("a mixed query needs every term, each in either language's field", () => {
        const condition = textCondition("burger لحم", ["name", "nameAr"]);
        expect(condition.$and).toHaveLength(2);
        const [latin, arabic] = condition.$and.map((c) => c.$or.map((f) => compile(Object.values(f)[0])));
        expect(latin[0].test("Beef Burger")).toBe(true);
        expect(arabic[1].test("برجر لحم")).toBe(true);
    });

    it("stays a literal: regex syntax typed next to Arabic is escaped", () => {
        const source = termPattern("بيتزا(.*)").$regex;
        expect(compile({ $regex: source, $options: "i" }).test("بيتزا(.*)")).toBe(true);
        expect(compile({ $regex: source, $options: "i" }).test("بيتزا كبيرة")).toBe(false);
    });
});
