/**
 * Turning what somebody typed into something safe to put in a query.
 *
 * Pure, and separated from everything that touches a database, because this is
 * the one place a user's raw string meets a query language and it has to be
 * testable exhaustively without one.
 *
 * The threat is not injection through the driver - values are passed as values,
 * never interpolated into a string - it is REGEX injection: `$regex` compiles
 * whatever it is given, so `(a+)+$` from a search box is a request for the server
 * to spend the rest of the afternoon backtracking. Every metacharacter is
 * escaped, so the only pattern a customer can build is a literal string - and
 * the only pattern THIS FILE builds around it is a fixed alternation of such
 * literals. No part of the final expression is user-controlled except the
 * escaped letters themselves.
 *
 * WHAT "BETTER MATCHING" MEANS HERE, and what it does not.
 *
 * The catalogue is small and lives in MongoDB, and the engine this project is
 * verified against evaluates neither `$text` nor any collation - so there is no
 * stemming, no fuzzy matching and no relevance score. What there is instead is
 * deterministic and explainable:
 *
 *  - the query is split into TERMS, and every term must match somewhere, in any
 *    order: "burger chicken" finds "Chicken Burger";
 *  - each term matches as a case-insensitive SUBSTRING, so "burg" finds
 *    "Cheeseburger" and "bur" finds "Burger House";
 *  - each term is expanded to its plausible SINGULAR AND PLURAL forms by a
 *    short list of English rules, so "burgers" finds "Chicken Burger" and
 *    "curry" finds "Spicy Curries";
 *  - a term that is exactly a CUISINE label matches restaurants of that cuisine.
 *
 *  - an ARABIC term matches however the name was spelled: any alef (ا أ إ آ),
 *    yeh or alef maqsura (ي ى), teh marbuta or heh (ة ه), with or without
 *    harakat or tatweel - "بيتزا" finds "البيتزا" and "بِيتزا".
 *
 * A misspelling is not found. "chiken" matches nothing, and this file says so
 * rather than pretending a substring is a spell-checker. Doing better needs an
 * index that computes similarity, which is a search engine, which the brief
 * rules out.
 */

import { arabicPatternSource, foldArabic, hasArabic } from "../../common/i18n/arabic";

/** Two characters is the shortest search worth running; one matches everything. */
export const MIN_QUERY_LENGTH = 2;
export const MAX_QUERY_LENGTH = 80;

/** A term shorter than this is a keystroke, not a word, and is not searched alone. */
export const MIN_TERM_LENGTH = 2;

/** Bounded: a query is at most this many terms, so a pattern cannot grow without limit. */
export const MAX_TERMS = 6;

/**
 * Escapes every character with meaning to a regular expression.
 *
 * The set is the full ECMAScript one rather than "the ones that seemed likely":
 * a partial list is how `\` or `-` gets through and quietly changes what the
 * pattern means.
 */
export const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");

/**
 * A literal phrase as a pattern source: escaped, and for Arabic widened to the
 * spellings of the same word (see `arabicPatternSource`). The widening adds only
 * fixed character classes; every user-typed character is still escaped.
 */
const literalSource = (phrase: string): string => (hasArabic(phrase) ? arabicPatternSource(phrase, escapeRegex) : escapeRegex(phrase));

/**
 * The normalised form of what was typed.
 *
 * Collapsing internal whitespace matters more than it looks: "chicken   burger"
 * and "chicken burger" are the same search, and a customer who pastes a name out
 * of a menu should not get nothing back because of a double space.
 */
export const normaliseQuery = (raw: string): string =>
    // Control characters (a NUL byte, say) are never part of a search, and the database refuses them in a pattern.
    raw.replace(/[\u0000-\u001f\u007f]/g, " ").trim().replace(/\s+/g, " ").slice(0, MAX_QUERY_LENGTH);

/**
 * What a query actually puts on the wire.
 *
 * `{ $regex, $options }` rather than a JavaScript `RegExp` object, and that is a
 * MEASURED choice rather than a stylistic one: on the wire-protocol server this
 * project verifies against, a driver-serialised BSON regex matches nothing at
 * all, while the operator form matches correctly. Both forms are equivalent on
 * real MongoDB, so the operator form is the one that works everywhere.
 */
export interface RegexExpression {
    $regex: string;
    $options: string;
}

/**
 * A case-insensitive "contains" expression over one literal phrase.
 *
 * Contains rather than prefix, because a customer searching "cheese" expects
 * "extra cheese pizza" - the middle of a name is where the useful word usually
 * is. Every character is escaped first, so the phrase can only ever match itself.
 */
export const containsPattern = (raw: string): RegexExpression => ({
    $regex: literalSource(normaliseQuery(raw)),
    $options: "i",
});

/**
 * A prefix expression, for suggestions.
 *
 * Anchored at the start because a type-ahead list is answering "what starts like
 * this" - a suggestion that matches in the middle of a long name looks like a
 * mistake while you are still typing.
 */
export const prefixPattern = (raw: string): RegexExpression => ({
    $regex: `^${literalSource(normaliseQuery(raw))}`,
    $options: "i",
});

/**
 * The expression as the database will interpret it.
 *
 * Exported so the pure tests can assert on SEMANTICS - "does this match that
 * string" - rather than on the spelling of an operator object. Compiling the
 * source with its options is exactly what the server does with it.
 */
export const compile = (expression: RegexExpression): RegExp =>
    new RegExp(expression.$regex, expression.$options);

/**
 * Whether a query is worth running at all.
 *
 * A one-character search matches most of the catalogue and is nobody's intent -
 * it is a keystroke on the way to a real search. Refusing it is cheaper than
 * serving a page of everything, and it is refused as a VALIDATION error rather
 * than answered with an empty list, because "too short" and "nothing matched"
 * are different answers and a client should be able to tell them apart.
 */
export const isSearchable = (raw: string): boolean => foldArabic(normaliseQuery(raw)).trim().length >= MIN_QUERY_LENGTH;

/* ------------------------------------------------------------------ Terms --- */

/**
 * The words of a query.
 *
 * Split on whitespace, lower-cased, deduplicated, and capped. Terms below the
 * minimum are dropped - "a la carte" searches "la" and "carte" - unless nothing
 * would be left, in which case the whole normalised query is the one term, so
 * "ab" still searches for "ab". Order is preserved so the compiled filter is
 * the same for the same input every time.
 */
export const tokenise = (raw: string): string[] => {
    // Harakat and tatweel are not letters: "بَ" is one letter long, and "ــ" is nothing.
    const query = foldArabic(normaliseQuery(raw)).replace(/\s+/g, " ").trim().toLowerCase();
    if (query.length === 0) return [];

    const seen = new Set<string>();
    const terms: string[] = [];
    for (const word of query.split(" ")) {
        if (word.length < MIN_TERM_LENGTH || seen.has(word)) continue;
        seen.add(word);
        terms.push(word);
        if (terms.length === MAX_TERMS) break;
    }

    return terms.length > 0 ? terms : [query];
};

const SIBILANT = /(s|x|z|ch|sh)$/;
const CONSONANT_Y = /[^aeiou]y$/;
/** The rules below are English rules; they apply to English-looking words only. */
const LATIN_WORD = /^[a-z]+$/;

/**
 * The singular and plural spellings a term might be stored under.
 *
 * A SHORT, DETERMINISTIC list of English rules and nothing cleverer - not a
 * stemmer, and it does not try to be one. Exactly one singular rule fires, the
 * most specific that applies, so "fries" yields "fry" without also yielding
 * "frie" (which would have made it match "fried"); "glass" does not become
 * "glas"; "bus" does not become "bu". A word the rules do not recognise yields
 * only itself: an Arabic term, a brand with digits, anything not plain Latin
 * letters. The forms are lower-cased, deduplicated, and the term itself always
 * comes first.
 */
export const wordForms = (term: string): string[] => {
    const forms = new Set<string>([term]);
    if (!LATIN_WORD.test(term)) return [...forms];
    const length = term.length;

    // Singular from plural - the first rule that fits, and only that one.
    if (length > 4 && term.endsWith("ies")) forms.add(`${term.slice(0, -3)}y`);
    else if (length > 4 && term.endsWith("oes")) forms.add(term.slice(0, -2));
    else if (length > 4 && term.endsWith("es") && SIBILANT.test(term.slice(0, -2))) forms.add(term.slice(0, -2));
    else if (length > 3 && term.endsWith("s") && !term.endsWith("ss") && !term.endsWith("us")) {
        forms.add(term.slice(0, -1));
    }

    // A word read as a plural is not pluralised again: "burgers" must not
    // yield "burgerses". Only a word no singular rule fitted is taken as singular.
    if (forms.size > 1) return [...forms];

    // Plural from singular.
    if (length > 2 && CONSONANT_Y.test(term)) forms.add(`${term.slice(0, -1)}ies`);
    else if (length > 2 && SIBILANT.test(term)) forms.add(`${term}es`);
    else if (length > 2 && !term.endsWith("s")) forms.add(`${term}s`);

    return [...forms];
};

/**
 * One term as a database expression: any of its forms, as a case-insensitive
 * substring.
 *
 * The alternation is built from ESCAPED literals joined by `|` inside a
 * non-capturing group. Those five characters - `(`, `?`, `:`, `|`, `)` - are the
 * whole of the syntax this function adds, and none of them comes from the user.
 * Longer forms come first so a plural is preferred over its stem where both
 * match, which only affects what the engine tries first, not what matches.
 */
export const termPattern = (term: string): RegexExpression => {
    if (hasArabic(term)) return { $regex: literalSource(term), $options: "i" };
    const forms = wordForms(term)
        .sort((a, b) => b.length - a.length || a.localeCompare(b))
        .map(escapeRegex);
    return {
        $regex: forms.length === 1 ? forms[0] : `(?:${forms.join("|")})`,
        $options: "i",
    };
};

/**
 * The full text condition for a query over the given fields.
 *
 * Shape: `{ $and: [ { $or: [ {f1: t1}, {f2: t1} ] }, { $or: [ ... t2 ... ] } ] }`
 * - every term must appear in at least one field, terms in any order. Returned
 * as a plain object so the repository can put it in a filter beside its own
 * conditions; it contains nothing the database will interpret except the
 * `$regex` expressions built above.
 */
export interface TextCondition {
    $and: Array<{ $or: Array<Record<string, RegexExpression>> }>;
}

/** A pattern that matches nothing - for a query with no searchable terms left. */
const NOTHING: RegexExpression = { $regex: "(?!)", $options: "i" };

export const textCondition = (raw: string, fields: readonly string[]): TextCondition => {
    const terms = tokenise(raw);
    // An empty `$and` is refused by the database; a query with nothing searchable in it finds nothing.
    if (terms.length === 0) return { $and: [{ $or: fields.map((field) => ({ [field]: NOTHING })) }] };
    return {
        $and: terms.map((term) => {
            const pattern = termPattern(term);
            return { $or: fields.map((field) => ({ [field]: pattern })) };
        }),
    };
};

/**
 * Which labels of a closed vocabulary a query names.
 *
 * Exact after normalisation: a term, or any of its singular/plural forms,
 * equal to a label. "burger" therefore names the cuisine `burgers`, and
 * "burgers place" does too - while "bur" names nothing, because a category
 * label is not something to match half of. Used for restaurants' cuisines,
 * whose values are a fixed enum, and returned in the vocabulary's own order.
 */
export const vocabularyMatches = (raw: string, vocabulary: readonly string[]): string[] => {
    const wanted = new Set<string>();
    for (const term of tokenise(raw)) {
        for (const form of wordForms(term)) wanted.add(form);
    }
    return vocabulary.filter((label) => wanted.has(label.toLowerCase()));
};
