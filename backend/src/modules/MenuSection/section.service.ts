import { sectionRepository, SectionRecord } from "./section.repository";
import { restaurantRepository } from "../Restaurant/restaurant.repository";
import { restaurantInReach } from "../Restaurant/restaurant.service";
import { recordAudit } from "../Audit/audit.service";
import { arabicValue } from "../../common/i18n/arabic";
import { AppError } from "../../common/errors/app-error";
import { Actor } from "../../common/types/actor";
import logger from "../../utils/logger";

/**
 * A restaurant's own menu sections. Administrators manage any restaurant's;
 * a vendor only those of restaurants it owns - anything else is 404. The
 * public sees the active sections of a listed restaurant.
 */

export const MAX_SECTIONS = 50;

export interface SectionResponse {
    _id: string;
    restaurantId: string;
    name: string;
    nameAr: string | null;
    sortOrder: number;
    isActive: boolean;
}

const toSection = (s: SectionRecord): SectionResponse => ({
    _id: String(s._id),
    restaurantId: String(s.restaurantId),
    name: s.name,
    nameAr: s.nameAr ?? null,
    sortOrder: s.sortOrder,
    isActive: s.isActive,
});

const RESTAURANT_NOT_FOUND = () => AppError.notFound("Restaurant not found", "RESTAURANT_NOT_FOUND");
const SECTION_NOT_FOUND = () => AppError.notFound("Menu section not found", "SECTION_NOT_FOUND");
const TAKEN = () => AppError.conflict("This restaurant already has a section with that name", "SECTION_EXISTS");

async function manageable(actor: Actor, restaurantId: string) {
    // The owner and the restaurant's staff run its menu.
    const restaurant = await restaurantInReach(actor, restaurantId, "operate");
    if (!restaurant) throw RESTAURANT_NOT_FOUND();
    return restaurant;
}

async function manageableSection(actor: Actor, sectionId: string): Promise<SectionRecord> {
    const section = await sectionRepository.findById(sectionId);
    if (!section) throw SECTION_NOT_FOUND();
    try {
        await manageable(actor, String(section.restaurantId));
    } catch {
        throw SECTION_NOT_FOUND();
    }
    return section;
}

export async function publicSections(restaurantId: string): Promise<{ sections: SectionResponse[] }> {
    if (!(await restaurantRepository.findActiveById(restaurantId))) throw RESTAURANT_NOT_FOUND();
    return { sections: (await sectionRepository.listFor(restaurantId, true)).map(toSection) };
}

export async function managedSections(actor: Actor, restaurantId: string): Promise<{ sections: SectionResponse[] }> {
    await manageable(actor, restaurantId);
    return { sections: (await sectionRepository.listFor(restaurantId, false)).map(toSection) };
}

export async function createSection(
    actor: Actor,
    restaurantId: string,
    input: { name: string; nameAr?: string | null; sortOrder?: number; isActive?: boolean }
): Promise<{ message: string; section: SectionResponse }> {
    await manageable(actor, restaurantId);
    const count = await sectionRepository.count(restaurantId);
    if (count >= MAX_SECTIONS) throw AppError.conflict(`A menu has at most ${MAX_SECTIONS} sections`, "TOO_MANY_SECTIONS");
    const created = await sectionRepository.create({
        restaurantId,
        name: input.name,
        nameAr: arabicValue(input.nameAr),
        // New sections go to the end unless placed.
        sortOrder: input.sortOrder ?? count,
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    });
    if (!created) throw TAKEN();
    await recordAudit(actor, "section.create", "section", String(created._id), ["name", ...(input.nameAr ? ["nameAr"] : [])]);
    return { message: "Section created", section: toSection(created) };
}

export async function updateSection(
    actor: Actor,
    sectionId: string,
    input: { name?: string; nameAr?: string | null; sortOrder?: number; isActive?: boolean }
): Promise<{ message: string; section: SectionResponse }> {
    await manageableSection(actor, sectionId);
    const set: Record<string, unknown> = {};
    if (input.name !== undefined) set.name = input.name;
    if (input.nameAr !== undefined) set.nameAr = arabicValue(input.nameAr);
    if (input.sortOrder !== undefined) set.sortOrder = input.sortOrder;
    if (input.isActive !== undefined) set.isActive = input.isActive;
    const updated = await sectionRepository.update(sectionId, set);
    if (updated === "taken") throw TAKEN();
    if (!updated) throw SECTION_NOT_FOUND();
    await recordAudit(actor, "section.update", "section", sectionId, Object.keys(set));
    return { message: "Section updated", section: toSection(updated) };
}

/** Puts every section of the restaurant in the order given - all of them, each once. */
export async function reorderSections(actor: Actor, restaurantId: string, sectionIds: string[]): Promise<{ message: string; sections: SectionResponse[] }> {
    await manageable(actor, restaurantId);
    const current = await sectionRepository.listFor(restaurantId, false);
    const known = new Set(current.map((s) => String(s._id)));
    if (sectionIds.length !== known.size || !sectionIds.every((id) => known.has(id))) {
        throw new AppError("Validation failed", 422, "VALIDATION_ERROR", [{ field: "sectionIds", message: "List every section of this restaurant exactly once" }]);
    }
    await sectionRepository.setOrder(restaurantId, sectionIds);
    await recordAudit(actor, "section.reorder", "section", restaurantId, ["sortOrder"]);
    return { message: "Sections reordered", sections: (await sectionRepository.listFor(restaurantId, false)).map(toSection) };
}

/** Its products stay on the menu, in no section. */
export async function deleteSection(actor: Actor, sectionId: string): Promise<{ message: string; productsMoved: number }> {
    await manageableSection(actor, sectionId);
    const productsMoved = await sectionRepository.remove(sectionId);
    await recordAudit(actor, "section.delete", "section", sectionId);
    logger.info(`Menu section ${sectionId} deleted by ${actor.id}; ${productsMoved} product(s) left without a section`);
    return { message: "Section deleted", productsMoved };
}
