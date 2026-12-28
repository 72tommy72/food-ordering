import { AppError } from "../../common/errors/app-error";

/**
 * Option groups and what a customer picks from them.
 *
 * A product may carry option groups ("Size", "Extras", "Sauce"). Each group
 * says how many options must be picked (`minSelect`) and may be picked
 * (`maxSelect`); each option may add to the price (`priceDelta`) and may be
 * switched off by the vendor (`available: false`).
 *
 *  - a group with `minSelect >= 1` is REQUIRED;
 *  - `maxSelect: 1` is a radio choice, more is a checklist;
 *  - a group the customer does not mention counts as zero picks.
 *
 * Pure: the cart (adding a line), checkout (re-pricing it) and the tests all
 * call the same function, so "what does this line cost" has one answer.
 */

export interface OptionDefinition {
    _id: unknown;
    name: string;
    nameAr?: string | null;
    priceDelta: number;
    available: boolean;
}

export interface OptionGroupDefinition {
    _id: unknown;
    name: string;
    nameAr?: string | null;
    minSelect: number;
    maxSelect: number;
    options: OptionDefinition[];
}

/** What the client sends for one group. */
export interface SelectionInput {
    groupId: string;
    optionIds: string[];
}

/** What a cart line or an order line stores: names and prices frozen at the time. */
export interface SelectionSnapshot {
    groupId: string;
    groupName: string;
    groupNameAr?: string | null;
    options: Array<{ optionId: string; name: string; nameAr?: string | null; priceDelta: number }>;
}

export interface PricedSelection {
    /** Base price plus every picked option's delta. */
    unitPrice: number;
    selections: SelectionSnapshot[];
    /** Stable identity of "this product with these picks" - equal picks, equal key. */
    key: string;
}

const invalid = (message: string, field = "selections") =>
    new AppError(message, 422, "INVALID_SELECTION", [{ field, message }]);

/** Two decimal places, as every amount in the system is stored. */
export const roundMoney = (value: number): number => Math.round(value * 100) / 100;

export function priceSelections(
    product: { _id: unknown; name: string; price: number; optionGroups?: OptionGroupDefinition[] },
    input: SelectionInput[] = []
): PricedSelection {
    const groups = product.optionGroups ?? [];
    const byGroup = new Map<string, SelectionInput>();
    for (const pick of input) {
        if (byGroup.has(pick.groupId)) throw invalid(`A group was sent twice for ${product.name}`);
        byGroup.set(pick.groupId, pick);
    }

    const known = new Set(groups.map((g) => String(g._id)));
    for (const groupId of byGroup.keys()) {
        if (!known.has(groupId)) throw invalid(`${product.name} has no such option group - the menu may have changed`);
    }

    let unitPrice = product.price;
    const selections: SelectionSnapshot[] = [];

    for (const group of groups) {
        const pick = byGroup.get(String(group._id));
        const ids = pick?.optionIds ?? [];
        if (new Set(ids).size !== ids.length) throw invalid(`An option was picked twice in "${group.name}"`);

        if (ids.length < group.minSelect) {
            throw invalid(
                group.minSelect === 1
                    ? `Choose an option for "${group.name}"`
                    : `Choose at least ${group.minSelect} options for "${group.name}"`
            );
        }
        if (ids.length > group.maxSelect) {
            throw invalid(`Choose at most ${group.maxSelect} option${group.maxSelect === 1 ? "" : "s"} for "${group.name}"`);
        }
        if (ids.length === 0) continue;

        const options = ids.map((id) => {
            const option = group.options.find((o) => String(o._id) === id);
            if (!option) throw invalid(`"${group.name}" has no such option - the menu may have changed`);
            if (!option.available) throw invalid(`"${option.name}" is not available right now`);
            unitPrice += option.priceDelta;
            return { optionId: String(option._id), name: option.name, nameAr: option.nameAr ?? null, priceDelta: option.priceDelta };
        });
        // Stored in the menu's order, not the click order, so equal picks look equal.
        options.sort(
            (a, b) =>
                group.options.findIndex((o) => String(o._id) === a.optionId) -
                group.options.findIndex((o) => String(o._id) === b.optionId)
        );
        selections.push({ groupId: String(group._id), groupName: group.name, groupNameAr: group.nameAr ?? null, options });
    }

    const key = [
        String(product._id),
        ...selections.map((s) => `${s.groupId}:${s.options.map((o) => o.optionId).join(",")}`),
    ].join("|");

    return { unitPrice: roundMoney(unitPrice), selections, key };
}

/**
 * Whether a product's option groups are internally consistent - checked when a
 * vendor saves a menu item, so a customer can never face a group that cannot
 * be satisfied.
 */
export interface GroupDraft {
    _id?: unknown;
    name: string;
    minSelect: number;
    maxSelect: number;
    options: Array<{ _id?: unknown; name: string; available?: boolean }>;
}

export function assertGroupsConsistent(groups: GroupDraft[]): void {
    const groupIds = new Set<string>();
    groups.forEach((group, g) => {
        const where = `optionGroups[${g}]`;
        if (group.minSelect > group.maxSelect) throw invalid(`"${group.name}": minSelect cannot exceed maxSelect`, where);
        const availableOptions = group.options.filter((o) => o.available !== false).length;
        if (group.minSelect > availableOptions) {
            throw invalid(`"${group.name}" requires ${group.minSelect} picks but offers ${availableOptions} available options`, where);
        }
        if (group._id !== undefined) {
            const id = String(group._id);
            if (groupIds.has(id)) throw invalid("Option group ids must be unique", where);
            groupIds.add(id);
        }
        const optionIds = new Set<string>();
        const names = new Set<string>();
        for (const option of group.options) {
            const name = option.name.trim().toLowerCase();
            if (names.has(name)) throw invalid(`"${group.name}" lists "${option.name}" twice`, where);
            names.add(name);
            if (option._id !== undefined) {
                if (optionIds.has(String(option._id))) throw invalid("Option ids must be unique within a group", where);
                optionIds.add(String(option._id));
            }
        }
    });
}
