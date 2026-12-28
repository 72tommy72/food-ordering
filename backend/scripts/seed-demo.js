/**
 * بيانات تجريبية كاملة للتطوير: حسابات + منطقة توصيل + 9 مطاعم بمنيوهات وصور
 * محلية + طلبات مكتملة بتقييمات (عشان أرقام المنصة تبقى حقيقية).
 * من فولدر backend:
 *   npm run build
 *   node scripts/seed-demo.js
 * تشغيله أكتر من مرة مش بيكرر أي حاجة: كل حاجة بتتعمل بـ upsert أو بمفتاح ثابت.
 */
require("dotenv/config");
const path = require("path");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");

const dist = (file) => require(path.join(__dirname, "..", "dist", file));
const { env } = dist("config/env");
const { User } = dist("modules/Auth/auth.model");
const { DeliveryZone } = dist("modules/Delivery/delivery.model");
const { Restaurant, Branch } = dist("modules/Restaurant/restaurant.model");
const { Category } = dist("modules/Category/category.model");
const { Product } = dist("modules/Product/product.model");
const { Address } = dist("modules/Address/address.model");
const { DriverProfile } = dist("modules/Driver/driver.model");
const { Banner } = dist("modules/Banner/banner.model");
const { Order } = dist("modules/Order/order.model");

const PASSWORD = "Demo1234";
const ACCOUNTS = [
    { role: "admin", userName: "demoadmin", phone: "+201000000001", email: "admin@demo.test" },
    { role: "vendor", userName: "demovendor", phone: "+201000000002", email: "vendor@demo.test" },
    { role: "driver", userName: "demodriver", phone: "+201000000003", email: "driver@demo.test" },
    // سواق تاني: الاوردر اللي محتاج سواقين، ومقارنة "اتاخد من حد تاني" محتاجة اتنين.
    { role: "driver", userName: "demodriver2", phone: "+201000000005", email: "driver2@demo.test" },
    { role: "customer", userName: "democustomer", phone: "+201000000004", email: "customer@demo.test" },
];
/** عملاء إضافيين: أصحاب الآراء اللي بتظهر على صفحة المطعم */
const DINERS = [
    { userName: "Nour Hassan", phone: "+201000000011" },
    { userName: "Karim Adel", phone: "+201000000012" },
    { userName: "Salma Fathy", phone: "+201000000013" },
    { userName: "Omar Tarek", phone: "+201000000014" },
    { userName: "Mariam Youssef", phone: "+201000000015" },
    { userName: "Youssef Amin", phone: "+201000000016" },
];

// صور المشروع نفسه في frontend/public/images - مفيش أي رابط خارجي هنا
const IMG = {
    banner: "/images/banner-ramadan-feast.jpg",
    nile: "/images/restaurant-nile-burger-house.jpg",
    sid: "/images/restaurant-abou-el-sid.jpg",
    pasta: "/images/restaurant-os-pasta.jpg",
    chicken: "/images/restaurant-cairo-chicken-co.jpg",
    seafood: "/images/restaurant-nile-seafood.jpg",
    sakura: "/images/restaurant-sakura-house.jpg",
    beirut: "/images/restaurant-beirut-grill.jpg",
    sweet: "/images/restaurant-sweet-corner.jpg",
    qahwa: "/images/restaurant-qahwa.jpg",
    monster: "/images/dish-nile-monster-smash.jpg",
    classic: "/images/dish-classic-single-smash.jpg",
    jalapeno: "/images/dish-cairo-jalapeno-smash.jpg",
    fries: "/images/dish-truffle-black-fries.jpg",
    parmesan: "/images/dish-parmesan-herb-fries.jpg",
    shake: "/images/dish-salted-caramel-shake.jpg",
    grill: "/images/dish-mixed-charcoal-grill.jpg",
    hawawshi: "/images/dish-spicy-hawawshi.jpg",
    koshary: "/images/dish-koshary.jpg",
    kofta: "/images/dish-grilled-kofta.jpg",
    tagliatelle: "/images/dish-truffle-tagliatelle.jpg",
    margherita: "/images/dish-margherita-pizza.jpg",
    pepperoni: "/images/dish-pepperoni-pizza.jpg",
    lasagna: "/images/dish-beef-lasagna.jpg",
    garlicBread: "/images/dish-garlic-bread.jpg",
    bucket: "/images/dish-crispy-chicken-bucket.jpg",
    chickenSandwich: "/images/dish-spicy-chicken-sandwich.jpg",
    grilledChicken: "/images/dish-grilled-chicken-half.jpg",
    tenders: "/images/dish-chicken-tenders.jpg",
    shrimp: "/images/dish-grilled-shrimp-skewers.jpg",
    fish: "/images/dish-fried-fish-plate.jpg",
    calamari: "/images/dish-calamari-rings.jpg",
    seafoodRice: "/images/dish-seafood-rice.jpg",
    nigiri: "/images/dish-salmon-nigiri.jpg",
    california: "/images/dish-california-roll.jpg",
    ramen: "/images/dish-tonkotsu-ramen.jpg",
    gyoza: "/images/dish-chicken-gyoza.jpg",
    hummus: "/images/dish-hummus-pita.jpg",
    falafel: "/images/dish-falafel-plate.jpg",
    shawarma: "/images/dish-chicken-shawarma.jpg",
    fattoush: "/images/dish-fattoush.jpg",
    croissant: "/images/dish-butter-croissant.jpg",
    cheesecake: "/images/dish-cheesecake.jpg",
    baklava: "/images/dish-baklava.jpg",
    tiramisu: "/images/dish-tiramisu.jpg",
    kunafa: "/images/dish-kunafa.jpg",
    latte: "/images/dish-spanish-latte.jpg",
    mocha: "/images/dish-iced-mocha.jpg",
    juice: "/images/dish-orange-juice.jpg",
};

const group = (name, nameAr, minSelect, maxSelect, options) => ({
    name, nameAr, minSelect, maxSelect,
    options: options.map(([n, ar, priceDelta, available = true]) => ({ name: n, nameAr: ar, priceDelta, available })),
});
const dish = (category, name, nameAr, price, image, description, descriptionAr, more = {}) =>
    ({ category, name, nameAr, price, image, description, descriptionAr, ...more });

const CATEGORIES = {
    Burgers: "برجر", "Sides & Fries": "مقبلات وبطاطس", "Drinks & Shakes": "مشروبات", Grills: "مشويات",
    Pasta: "مكرونة", Pizza: "بيتزا", Seafood: "سي فود", Sushi: "سوشي", Ramen: "رامن", Sandwiches: "سندوتشات", Asian: "آسيوي",
    Lebanese: "لبناني", Salads: "سلطات", Chicken: "فراخ", Egyptian: "مصري", Bakery: "مخبوزات",
    Desserts: "حلويات", Coffee: "قهوة", Juices: "عصاير",
};

const RESTAURANTS = [
    {
        slug: "nile-burger-house", name: "Nile Burger House", nameAr: "نايل برجر هاوس", cuisines: ["burgers", "sandwiches"], image: IMG.nile, prep: 20,
        rating: [4.8, 428], service: [4.9, 310], branch: { name: "Zamalek Flagship", nameAr: "فرع الزمالك", area: "Zamalek", line1: "26th of July St." },
        description: "Handcrafted smash burgers using freshly ground prime beef, potato brioche buns baked daily, and signature homemade sauces.",
        descriptionAr: "برجر سماش من لحم بقري مفروم طازة، عيش بريوش بيتخبز كل يوم، وصوصات بيتي.",
        dishes: [
            dish("Burgers", "The Nile Monster Smash", "نايل مونستر سماش", 130, IMG.monster, "Double dry-aged Angus patties, vintage cheddar, caramelized onions and truffle mayo on toasted brioche.", "قطعتين لحم أنجوس، شيدر معتق، بصل مكرمل ومايونيز ترافل على عيش بريوش.", {
                chefPick: true,
                optionGroups: [
                    group("Choose Size", "اختار الحجم", 1, 1, [["Single Patty (150g)", "قطعة (150 جم)", 0], ["Double Monster Patty (300g)", "قطعتين (300 جم)", 45], ["Triple Beast Patty (450g)", "3 قطع (450 جم)", 85]]),
                    group("Extras & Toppings", "إضافات", 0, 3, [["Extra Smoked Bacon", "بيكن مدخن", 25], ["Melted Jalapeño Cheese Sauce", "صوص جبنة هالبينو", 20], ["Crispy Fried Onion Strings", "بصل مقرمش", 15], ["Truffle Mushroom Glaze", "صوص مشروم ترافل", 30, false]]),
                    group("Add a Drink", "ضيف مشروب", 0, 1, [["Fresh Mint Lemonade", "ليمون بالنعناع", 25], ["Salted Caramel Milkshake", "ميلك شيك كراميل", 45]]),
                ],
            }),
            dish("Burgers", "Classic Single Smash", "كلاسيك سينجل سماش", 95, IMG.classic, "Single Angus smash patty with house relish and melted American cheese.", "قطعة لحم أنجوس مع صوص البيت وجبنة أمريكي."),
            dish("Burgers", "Cairo Fiery Jalapeño Smash", "كايرو فايري هالبينو", 140, IMG.jalapeno, "Double patty with charred jalapeños, spicy pepper jack and chipotle aioli.", "قطعتين لحم مع هالبينو مشوي وجبنة حارة وصوص شيبوتلي.", { quantity: 0 }),
            dish("Sides & Fries", "Truffle Black Fries", "بطاطس بالترافل", 45, IMG.fries, "Hand-cut potatoes tossed in black truffle oil, rosemary salt and shaved parmesan.", "بطاطس مقطعة يدوي بزيت الترافل وملح الروزماري والبارميزان."),
            dish("Sides & Fries", "Parmesan Herb Loaded Fries", "بطاطس بالبارميزان", 35, IMG.parmesan, "Triple-cooked potatoes with parmesan and fresh herbs.", "بطاطس مقرمشة بالبارميزان والأعشاب."),
            dish("Drinks & Shakes", "Salted Caramel Shake", "ميلك شيك كراميل مملح", 40, IMG.shake, "Craft dairy shake with salted caramel reduction.", "ميلك شيك بصوص الكراميل المملح."),
        ],
    },
    {
        slug: "abou-el-sid", name: "Abou El Sid", nameAr: "أبو السيد", cuisines: ["egyptian", "grill"], image: IMG.sid, prep: 30,
        rating: [4.6, 310], service: [4.7, 204], branch: { name: "Zamalek Branch", nameAr: "فرع الزمالك", area: "Zamalek", line1: "157 26th of July St." },
        description: "Authentic Egyptian kitchen and charcoal grills.", descriptionAr: "أكل مصري أصيل ومشويات على الفحم.",
        dishes: [
            dish("Grills", "Mixed Charcoal Grill", "مشكل مشويات", 220, IMG.grill, "Shish taouk and lamb kofta skewers with tahina and pickles.", "شيش طاووق وكفتة ضاني مع طحينة ومخلل.", {
                chefPick: true,
                optionGroups: [group("Portion", "الحجم", 1, 1, [["Single Skewer Set", "طقم فردي", 0], ["Family Platter (4)", "طبق عائلي (٤)", 160]])],
            }),
            dish("Egyptian", "Spicy Hawawshi", "حواوشي حار", 85, IMG.hawawshi, "Spiced minced meat baked inside baladi bread.", "لحمة مفرومة متبلة في عيش بلدي."),
            dish("Egyptian", "Koshary Bowl", "كشري", 55, IMG.koshary, "Rice, lentils and pasta with spiced tomato sauce and crispy onions.", "رز وعدس ومكرونة بصوص طماطم مسبك وبصل مقرمش."),
            dish("Egyptian", "Kofta in Tahina", "كفتة بالطحينة", 165, IMG.kofta, "Baked lamb kofta in a tahina and tomato sauce.", "كفتة ضاني في صوص طحينة وطماطم."),
        ],
    },
    {
        slug: "os-pasta", name: "O's Pasta", nameAr: "أوز باستا", cuisines: ["italian", "pizza"], image: IMG.pasta, prep: 25,
        rating: [4.7, 198], service: [4.8, 150], branch: { name: "Zamalek Branch", nameAr: "فرع الزمالك", area: "Zamalek", line1: "6 Taha Hussein St." },
        description: "Handmade pasta and wood-fired pizza, rolled and stretched every day.", descriptionAr: "مكرونة بيتي وبيتزا على الحطب، بتتعمل طازة كل يوم.",
        dishes: [
            dish("Pasta", "Truffle Tagliatelle", "تالياتيلي بالترافل", 165, IMG.tagliatelle, "Fresh tagliatelle in a creamy truffle sauce with parmesan.", "تالياتيلي طازة بصوص ترافل كريمي وبارميزان.", { chefPick: true }),
            dish("Pizza", "Margherita", "مارجريتا", 140, IMG.margherita, "San Marzano tomato, fior di latte and basil.", "صوص طماطم وفيور دي لاتي وريحان.", {
                optionGroups: [group("Size", "الحجم", 1, 1, [["Medium 30cm", "وسط ٣٠ سم", 0], ["Large 40cm", "كبير ٤٠ سم", 55]])],
            }),
            dish("Pizza", "Pepperoni", "بيبروني", 170, IMG.pepperoni, "Spicy beef pepperoni over mozzarella.", "بيبروني لحم حار على موتزاريلا."),
            dish("Pasta", "Beef Lasagna", "لازانيا باللحمة", 175, IMG.lasagna, "Layered pasta with minced beef, bechamel and parmesan.", "طبقات مكرونة مع لحمة مفرومة وبشاميل وبارميزان."),
            dish("Pasta", "Garlic Bread", "عيش بالثوم", 55, IMG.garlicBread, "Toasted bread with garlic butter and mozzarella.", "عيش محمص بزبدة الثوم والموتزاريلا."),
        ],
    },
    {
        slug: "cairo-chicken-co", name: "Cairo Chicken Co.", nameAr: "كايرو تشيكن", cuisines: ["chicken", "sandwiches"], image: IMG.chicken, prep: 22,
        rating: [4.5, 264], service: [4.6, 190], branch: { name: "Mohandessin Branch", nameAr: "فرع المهندسين", area: "Mohandessin", line1: "12 Gameat El Dowal St." },
        description: "Buttermilk-brined fried chicken, grilled plates and stacked sandwiches.", descriptionAr: "فراخ مقرمشة متبلة باللبن، أطباق مشوية وسندوتشات محشية.",
        dishes: [
            dish("Chicken", "Crispy Chicken Bucket", "دلو الفراخ المقرمشة", 260, IMG.bucket, "Eight pieces of buttermilk fried chicken with house dip.", "٨ قطع فراخ مقرمشة مع صوص البيت.", {
                chefPick: true,
                optionGroups: [group("Heat", "درجة الحرارة", 1, 1, [["Mild", "هادي", 0], ["Hot", "حار", 0], ["Extra Hot", "حار جداً", 10]])],
            }),
            dish("Sandwiches", "Spicy Chicken Sandwich", "سندوتش فراخ حار", 95, IMG.chickenSandwich, "Crispy thigh fillet, slaw and chipotle mayo in a brioche bun.", "فيليه فراخ مقرمش مع كول سلو ومايونيز شيبوتلي في عيش بريوش."),
            dish("Chicken", "Grilled Chicken Half", "نص فرخة مشوية", 180, IMG.grilledChicken, "Charcoal-grilled half chicken with garlic sauce.", "نص فرخة على الفحم مع صوص الثوم."),
            dish("Chicken", "Chicken Tenders", "استربس فراخ", 110, IMG.tenders, "Five tenders with fries and a dip.", "٥ قطع استربس مع بطاطس وصوص.", { quantity: 0 }),
        ],
    },
    {
        slug: "nile-seafood", name: "Nile Seafood", nameAr: "نايل سي فود", cuisines: ["seafood"], image: IMG.seafood, prep: 35,
        rating: [4.6, 152], service: [4.5, 121], branch: { name: "Maadi Branch", nameAr: "فرع المعادي", area: "Maadi", line1: "9 Road 231" },
        description: "Daily catch from the Red Sea, grilled over charcoal.", descriptionAr: "صيد اليوم من البحر الأحمر، مشوي على الفحم.",
        dishes: [
            dish("Seafood", "Grilled Shrimp Skewers", "جمبري مشوي", 240, IMG.shrimp, "Six shrimp skewers with lemon butter and garlic.", "٦ أسياخ جمبري مع زبدة ليمون وثوم.", { chefPick: true }),
            dish("Seafood", "Grilled Fish Plate", "طبق سمك مشوي", 210, IMG.fish, "Whole grilled sea bass with tahina and rice.", "سمك قشر بياض مشوي مع طحينة ورز."),
            dish("Seafood", "Calamari Rings", "كاليماري", 160, IMG.calamari, "Crispy calamari with spicy aioli.", "كاليماري مقرمش مع أيولي حار."),
            dish("Seafood", "Seafood Rice", "أرز سي فود", 190, IMG.seafoodRice, "Rice with shrimp, mussels and calamari.", "أرز بالجمبري والموتيا والكاليماري."),
        ],
    },
    {
        slug: "sakura-house", name: "Sakura House", nameAr: "ساكورا هاوس", cuisines: ["sushi", "asian"], image: IMG.sakura, prep: 30,
        rating: [4.7, 143], service: [4.8, 98], branch: { name: "Downtown Branch", nameAr: "فرع وسط البلد", area: "Downtown", line1: "4 Talaat Harb St." },
        description: "Sushi counter and ramen kitchen in a quiet wooden room.", descriptionAr: "بار سوشي ومطبخ رامن في مكان خشب هادي.",
        dishes: [
            dish("Sushi", "Salmon Nigiri (4)", "سالمون نيجيري (٤)", 150, IMG.nigiri, "Four pieces of salmon nigiri with wasabi.", "٤ قطع سالمون نيجيري مع واسابي."),
            dish("Sushi", "California Roll", "كاليفورنيا رول", 130, IMG.california, "Eight pieces with crab, avocado and sesame.", "٨ قطع بالكابوريا والأفوكادو والسمسم.", { chefPick: true }),
            dish("Ramen", "Tonkotsu Ramen", "رامن تونكوتسو", 175, IMG.ramen, "Pork broth, chashu, soft egg and noodles.", "شوربة لحم الخنزير، تشاشو، بيضة طرية ونودلز.", {
                optionGroups: [group("Extras", "إضافات", 0, 2, [["Extra Egg", "بيضة زيادة", 20], ["Extra Chashu", "تشاشو زيادة", 45]])],
            }),
            dish("Asian", "Chicken Gyoza", "جوزا فراخ", 95, IMG.gyoza, "Six pan-fried dumplings with soy dip.", "٦ قطع جوزا مقلية مع صوص صويا."),
        ],
    },
    {
        slug: "beirut-grill", name: "Beirut Grill", nameAr: "بيروت جريل", cuisines: ["lebanese", "syrian"], image: IMG.beirut, prep: 28,
        rating: [4.5, 189], service: [4.6, 142], branch: { name: "Heliopolis Branch", nameAr: "فرع مصر الجديدة", area: "Heliopolis", line1: "22 Baghdad St." },
        description: "Levantine mezze, charcoal shawarma and fresh bread from the oven.", descriptionAr: "مزة شامي، شاورما على الفحم وعيش طازة من الفرن.",
        dishes: [
            dish("Lebanese", "Hummus & Pita", "حمص بالعيش", 65, IMG.hummus, "Silky hummus with olive oil, chickpeas and warm pita.", "حمص ناعم بزيت زيتون وحمص محمص وعيش سخن."),
            dish("Lebanese", "Falafel Plate", "طبق فلافل", 75, IMG.falafel, "Eight falafel with tahina and pickles.", "٨ قطع فلافل مع طحينة ومخلل."),
            dish("Lebanese", "Chicken Shawarma Plate", "طبق شاورما فراخ", 155, IMG.shawarma, "Shawarma with garlic sauce, fries and pickles.", "شاورما مع صوص الثوم وبطاطس ومخلل.", {
                optionGroups: [group("Bread", "العيش", 1, 1, [["Saj", "صاج", 0], ["Markouk", "مرقوق", 5]])],
            }),
            dish("Salads", "Fattoush", "فتوش", 70, IMG.fattoush, "Garden salad with sumac and crispy bread.", "سلطة خضرا بالسماق وعيش مقرمش."),
        ],
    },
    {
        slug: "sweet-corner", name: "Sweet Corner", nameAr: "سويت كورنر", cuisines: ["bakery", "desserts"], image: IMG.sweet, prep: 15,
        rating: [4.8, 356], service: [4.7, 233], branch: { name: "Zamalek Branch", nameAr: "فرع الزمالك", area: "Zamalek", line1: "18 Brazil St." },
        description: "French pastry counter and Egyptian sweets, baked every morning.", descriptionAr: "معجنات فرنساوي وحلويات مصرية، بتتعمل كل صباح.",
        dishes: [
            dish("Bakery", "Pain au Chocolat", "بان بالشوكولاتة", 45, IMG.croissant, "Laminated dough with dark chocolate, baked in house.", "عجينة مورقة بالشوكولاتة الداكنة، مخبوزة عندنا."),
            dish("Desserts", "New York Cheesecake", "تشيز كيك", 85, IMG.cheesecake, "Baked cheesecake with a butter biscuit base.", "تشيز كيك مخبوز على قاعدة بسكوت بالزبدة.", { chefPick: true }),
            dish("Desserts", "Pistachio Baklava (6)", "بقلاوة فستق (٦)", 110, IMG.baklava, "Six pieces with pistachio and syrup.", "٦ قطع بالفستق والشربات."),
            dish("Desserts", "Tiramisu", "تيراميسو", 95, IMG.tiramisu, "Mascarpone, espresso and cocoa.", "ماسكربوني وإسبريسو وكاكاو."),
            dish("Desserts", "Kunafa with Pistachio", "كنافة بالفستق", 120, IMG.kunafa, "Crisp kunafa with cream and pistachio.", "كنافة مقرمشة بالقشطة والفستق.", { quantity: 0 }),
        ],
    },
    {
        slug: "qahwa", name: "Qahwa", nameAr: "قهوة", cuisines: ["coffee", "juices"], image: IMG.qahwa, prep: 10,
        rating: [4.9, 412], service: [4.8, 301], branch: { name: "Zamalek Branch", nameAr: "فرع الزمالك", area: "Zamalek", line1: "3 Shagaret El Dor St." },
        description: "Specialty espresso bar and cold-pressed juices.", descriptionAr: "بار قهوة مختصة وعصاير باردة.",
        dishes: [
            dish("Coffee", "Spanish Latte", "سبانيش لاتيه", 65, IMG.latte, "Double espresso with condensed milk.", "دبل إسبريسو مع لبن مكثف.", {
                chefPick: true,
                optionGroups: [group("Size", "الحجم", 1, 1, [["Regular", "عادي", 0], ["Large", "كبير", 15]]), group("Milk", "اللبن", 1, 1, [["Full fat", "كامل الدسم", 0], ["Oat", "شوفان", 10]])],
            }),
            dish("Coffee", "Iced Mocha", "آيس موكا", 75, IMG.mocha, "Espresso, chocolate and cold milk over ice.", "إسبريسو وشوكولاتة ولبن بارد على تلج."),
            dish("Juices", "Fresh Orange Juice", "عصير برتقان", 45, IMG.juice, "Squeezed to order.", "معصور في اللحظة."),
        ],
    },
];

const findOrCreate = async (Model, where, data) => (await Model.findOne(where)) ?? Model.create({ ...where, ...data });

/** مولد أرقام ثابت: نفس الأرقام كل مرة، عشان البيانات التجريبية متتغيرش من تشغيل للتاني. */
const random = (seed) => {
    let s = seed >>> 0;
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
    };
};

const REVIEWS = [
    [5, "Arrived hot and ten minutes early. Packaging was spotless."],
    [5, "Best burger I have had in Zamalek this year."],
    [4, "Great food, the fries were slightly soft by the time it arrived."],
    [5, "The courier called before the doorbell, very considerate."],
    [4, "Portions are generous and the price is fair."],
    [3, "Tasty but the order took longer than the estimate."],
    [5, "Ordered three times this month, never disappoints."],
    [4, "Good value, would order again on a weekday."],
];

const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);
const plusMinutes = (date, minutes) => new Date(date.getTime() + minutes * 60000);

async function main() {
    if (env.NODE_ENV === "production") throw new Error("سكريبت التجربة مش بيشتغل في production");
    await mongoose.connect(env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });

    const hash = await bcrypt.hash(PASSWORD, env.SALT_ROUNDS);
    const users = {};
    for (const { role, userName, phone, email } of ACCOUNTS) {
        const set = { userName, phone, role, password: hash, isConfirmed: true, language: "en" };
        const saved = await User.findOneAndUpdate({ email }, { $set: set }, { upsert: true, new: true, setDefaultsOnInsert: true });
        // كل سواق ليه مفتاحه الخاص: users.driver الأول، والتاني users.driver2.
        if (role === "driver") (users.driver ? (users.driver2 = saved) : (users.driver = saved));
        else users[role] = saved;
    }
    const diners = [];
    for (const [index, diner] of DINERS.entries()) {
        const email = `diner${index + 1}@demo.test`;
        diners.push(await User.findOneAndUpdate({ email }, { $set: { ...diner, email, role: "customer", password: hash, isConfirmed: true, language: "en" } }, { upsert: true, new: true, setDefaultsOnInsert: true }));
    }

    const zone = await findOrCreate(DeliveryZone, { city: "Cairo", name: "Zamalek" }, { nameAr: "الزمالك", fee: 15, minimumOrder: 80, etaMinutes: 15 });
    await DeliveryZone.updateOne({ _id: zone._id }, { $set: { isActive: true, fee: 15, minimumOrder: 80, etaMinutes: 15, cityAr: "القاهرة" } });

    const categories = {};
    for (const [name, nameAr] of Object.entries(CATEGORIES)) {
        categories[name] = await findOrCreate(Category, { name }, { nameAr, createdBy: users.admin._id });
    }

    // مطعم النسخة القديمة من السكريبت
    await Restaurant.updateOne({ slug: "demo-burger" }, { $set: { isActive: false } });

    // أسماء عربية لبيانات الفروع: العنوان الإنجليزي هو اللي في التصميم، والاسم العربي للعرض.
    const AREAS_AR = { Zamalek: "الزمالك", Mohandessin: "المهندسين", Maadi: "المعادي", Downtown: "وسط البلد", Heliopolis: "مصر الجديدة" };
    const STREETS_AR = {
        "26th of July St.": "شارع ٢٦ يوليو",
        "157 26th of July St.": "١٥٧ شارع ٢٦ يوليو",
        "6 Taha Hussein St.": "٦ شارع طه حسين",
        "12 Gameat El Dowal St.": "١٢ شارع جامعة الدول العربية",
        "9 Road 231": "٩ شارع ٢٣١",
        "4 Talaat Harb St.": "٤ شارع طلعت حرب",
        "22 Baghdad St.": "٢٢ شارع بغداد",
        "18 Brazil St.": "١٨ شارع البرازيل",
        "3 Shagaret El Dor St.": "٣ شارع شجرة الدر",
    };
    const arabicAddress = (a) => ({
        line1Ar: STREETS_AR[a.line1] ?? null,
        areaAr: AREAS_AR[a.area] ?? null,
        cityAr: !a.city || a.city === "Cairo" ? "القاهرة" : null,
    });

    const picture = (url) => ({ url, id: "demo" });
    const restaurants = [];
    for (const r of RESTAURANTS) {
        const restaurant = await findOrCreate(Restaurant, { slug: r.slug }, { name: r.name, createdBy: users.admin._id });
        await Restaurant.updateOne({ _id: restaurant._id }, {
            $set: {
                nameAr: r.nameAr, description: r.description, descriptionAr: r.descriptionAr, cuisines: r.cuisines,
                cover: picture(r.image), ownerId: users.vendor._id, isActive: true,
                ratingAverage: r.rating[0], ratingCount: r.rating[1], serviceRatingAverage: r.service[0], serviceRatingCount: r.service[1],
            },
        });
        // مواعيد العمل الفاضية معناها مفتوح طول اليوم
        const branch = await findOrCreate(Branch, { restaurantId: restaurant._id, name: r.branch.name }, {
            nameAr: r.branch.nameAr, phone: "+201000000005", openingHours: [], preparationMinutes: r.prep,
            address: { line1: r.branch.line1, area: r.branch.area, city: "Cairo", location: { lat: 30.0626, lng: 31.2197 } },
        });
        await Branch.updateOne(
            { _id: branch._id },
            { $set: { isAcceptingOrders: true, address: { line1: r.branch.line1, area: r.branch.area, city: "Cairo", ...arabicAddress(r.branch), location: { lat: 30.0626, lng: 31.2197 } } }, $addToSet: { servesZones: zone._id } }
        );

        const menu = [];
        for (const { name, category, image, quantity = 500, optionGroups = [], ...fields } of r.dishes) {
            const product = await findOrCreate(Product, { branchId: branch._id, name }, {
                ...fields, category: categories[category]._id, image: picture(image), optionGroups, createdBy: users.vendor._id,
            });
            await Product.updateOne({ _id: product._id }, {
                $set: { quantity, available: true, image: picture(image), chefPick: fields.chefPick === true, price: fields.price, description: fields.description, descriptionAr: fields.descriptionAr },
            });
            menu.push({ _id: product._id, name, nameAr: fields.nameAr, price: fields.price, image });
        }
        restaurants.push({ ...r, restaurant, branch, menu });
    }

    // المفضلة التجريبية: قلوب على ٦ مطاعم و٦ أطباق من ٣ مطاعم مختلفة،
    // عشان صفحة المفضلة تبقى مليانة من أول تشغيل من غير ما حد يدوس قلب.
    const { Favorite } = dist("modules/Favorite/favorite.model");
    const heart = async (kind, targetId, hoursAgo) => {
        if (!targetId) return 0;
        await Favorite.updateOne(
            { userId: users.customer._id, kind, targetId },
            { $setOnInsert: { createdAt: new Date(Date.now() - hoursAgo * 3600_000) } },
            { upsert: true }
        );
        return 1;
    };
    const FAVOURITE_RESTAURANTS = ["nile-burger-house", "abou-el-sid", "cairo-chicken-co", "sakura-house", "beirut-grill", "qahwa"];
    const FAVOURITE_DISHES = [
        ["nile-burger-house", "The Nile Monster Smash"],
        ["nile-burger-house", "Truffle Black Fries"],
        ["sweet-corner", "Pistachio Baklava (6)"],
        ["sweet-corner", "Tiramisu"],
        ["qahwa", "Spanish Latte"],
        ["qahwa", "Iced Mocha"],
    ];
    let savedRestaurants = 0;
    let savedDishes = 0;
    for (const [i, slug] of FAVOURITE_RESTAURANTS.entries()) {
        const found = restaurants.find((r) => r.slug === slug);
        savedRestaurants += await heart("restaurant", found?.restaurant._id, 40 - i * 5);
    }
    for (const [i, [slug, dishName]] of FAVOURITE_DISHES.entries()) {
        const found = restaurants.find((r) => r.slug === slug);
        savedDishes += await heart("product", found?.menu.find((m) => m.name === dishName)?._id, 30 - i * 4);
    }

    const banner = await findOrCreate(Banner, { title: "Ramadan Delights & Feast Deals" }, {
        titleAr: "لمة رمضان وعزومات", subtitle: "Charcoal grills and Egyptian favourites, delivered hot",
        subtitleAr: "مشويات على الفحم وأكل مصري يوصلك سخن", image: picture(IMG.banner),
        link: { type: "restaurant", target: String(restaurants[1].restaurant._id) }, createdBy: users.admin._id,
    });
    await Banner.updateOne({ _id: banner._id }, { $set: { isActive: true } });

    const address = (await Address.findOne({ userId: users.customer._id })) ?? await Address.create({
        userId: users.customer._id, label: "home", line1: "14 Brazil St", area: "Zamalek", city: "Cairo",
        zoneId: zone._id, phone: users.customer.phone, location: { lat: 30.0609, lng: 31.2211 }, isDefault: true,
    });
    // الأسماء العربية للعرض: العنوان اللي كتبه العميل بنفسه مالوش نسخة عربية.
    await Address.updateOne({ _id: address._id }, { $set: { areaAr: "الزمالك", cityAr: "القاهرة" } });

    await DriverProfile.updateOne(
        { userId: users.driver._id },
        { $set: { isActive: true, onShift: true, vehicle: "motorcycle" } },
        { upsert: true }
    );
    await DriverProfile.updateOne(
        { userId: users.driver2._id },
        { $set: { isActive: true, onShift: true, vehicle: "motorcycle" } },
        { upsert: true }
    );

    /* ---------------------------------------------------------------- طلبات */
    const ORDER_COUNT = 72;
    // الطلبات التجريبية بتتعاد من الأول كل مرة: نفس المفتاح، نفس الأرقام، ونفس التوزيع.
    await Order.deleteMany({ idempotencyKey: /^demo-order-/ });
    let created = 0;
    for (let i = 0; i < ORDER_COUNT; i += 1) {
        const key = `demo-order-${i}`;
        const rnd = random(i * 7919 + 13);
        const owner = i % 2 === 0 ? diners[(i * 5 + 1) % diners.length] : users.customer;

        const entry = restaurants[i % restaurants.length];
        const picks = entry.menu.filter((p) => p.price > 0);
        const lineCount = 1 + (i % 3);
        const items = [];
        for (let n = 0; n < lineCount; n += 1) {
            const product = picks[(i * 3 + n * 5) % picks.length];
            if (items.some((line) => String(line.productId) === String(product._id))) continue;
            const quantity = 1 + ((i + n) % 2);
            const unitPrice = product.price;
            items.push({
                productId: product._id, name: product.name, nameAr: product.nameAr ?? null, image: product.image,
                basePrice: product.price, selections: [], unitPrice, quantity, lineTotal: unitPrice * quantity,
            });
        }
        if (!items.length) continue;

        const totalBefore = items.reduce((sum, line) => sum + line.lineTotal, 0);
        const deliveryFee = zone.fee;
        const tip = i % 6 === 0 ? 10 : 0;
        const totalPrice = totalBefore + deliveryFee + tip;

        const placed = plusMinutes(daysAgo(ORDER_COUNT - i + 1), Math.round(rnd() * 600));
        const pickedUpAt = plusMinutes(placed, entry.prep);
        const deliveredAt = plusMinutes(pickedUpAt, 14 + ((i * 7) % 22));
        const [rating, comment] = REVIEWS[i % REVIEWS.length];
        const ratedAt = plusMinutes(deliveredAt, 25);

        const order = await Order.create({
            userId: owner._id,
            restaurantId: entry.restaurant._id,
            restaurantName: entry.name,
            restaurantNameAr: entry.nameAr,
            branchId: entry.branch._id,
            branchName: entry.branch.name,
            branchNameAr: entry.branch.nameAr,
            items,
            totalBefore, discount: 0, deliveryFee, tip, totalPrice,
            currency: "EGP",
            fulfillment: "delivery",
            contactPhone: owner.phone,
            branchAddress: { line1: entry.branch.address.line1, area: entry.branch.address.area, city: "Cairo", ...arabicAddress(entry.branch.address), location: { lat: 30.0626, lng: 31.2197 } },
            branchPhone: "+201000000005",
            deliveryAddress: {
                label: "home", line1: address.line1, area: address.area, areaAr: "الزمالك", city: address.city, cityAr: "القاهرة",
                zoneId: zone._id, zoneName: zone.name, zoneNameAr: zone.nameAr ?? "الزمالك", phone: owner.phone,
            },
            etaMinutes: entry.prep + 20,
            paymentMethod: i % 4 === 0 ? "card" : "cash",
            paymentStatus: "paid",
            cardCharged: i % 4 === 0 ? totalPrice : undefined,
            orderStatus: "delivered",
            timeline: [
                { status: "pending", at: placed, byRole: "customer" },
                { status: "processing", at: plusMinutes(placed, 2), byRole: "vendor" },
                { status: "ready", at: pickedUpAt, byRole: "vendor" },
                { status: "out_for_delivery", at: pickedUpAt, byRole: "driver" },
                { status: "delivered", at: deliveredAt, byRole: "driver" },
            ],
            delivery: {
                driverId: users.driver._id, driverName: "demodriver", assignedAt: plusMinutes(placed, entry.prep - 5),
                assignedBy: "system", pickedUpAt, deliveredAt,
            },
            idempotencyKey: key,
            placedAt: placed,
            rating: { restaurant: rating, driver: 5, ...(i % 3 === 2 ? {} : { comment }), at: ratedAt },
        });
        // التواريخ بتتكتب بعد الإنشاء: Mongoose بيحط createdAt وقت الحفظ.
        await Order.updateOne({ _id: order._id }, { $set: { createdAt: placed, updatedAt: deliveredAt } }, { timestamps: false });
        created += 1;
    }

    /* ------------------------------------------------------ طلبات شغالة */
    // طلبات لسه في الطريق: واحد على الأقل في كل عمود في شاشة المطبخ، وآخر
    // العميل بيتابعه من شاشة تتبع الطلب.
    await Order.deleteMany({ idempotencyKey: /^demo-live-/ });
    const LIVE = [
        { status: "pending", owner: users.customer, index: 4, minutesAgo: 1, payment: "cash", tip: 0 },
        { status: "pending", owner: diners[0], index: 1, minutesAgo: 3, payment: "card", tip: 10 },
        { status: "processing", owner: diners[1], index: 2, minutesAgo: 9, payment: "cash", tip: 0 },
        { status: "ready", owner: diners[2], index: 6, minutesAgo: 16, payment: "card", tip: 15, driver: true },
        { status: "out_for_delivery", owner: users.customer, index: 5, minutesAgo: 24, payment: "cash", tip: 10, driver: true },
        // طلبات استلام من الفرع: تاب Pickup في شاشة المطعم بيبان فاضي من غيرهم.
        { status: "pending", owner: diners[3], index: 2, minutesAgo: 2, payment: "card", tip: 0, pickup: true },
        { status: "processing", owner: diners[4], index: 3, minutesAgo: 11, payment: "cash", tip: 0, pickup: true },
        { status: "ready", owner: users.customer, index: 7, minutesAgo: 18, payment: "card", tip: 0, pickup: true },
    ];
    let live = 0;
    for (const [n, spec] of LIVE.entries()) {
        const entry = restaurants[spec.index % restaurants.length];
        const picks = entry.menu.filter((p) => p.price > 0);
        const items = [];
        for (let k = 0; k < 2; k += 1) {
            const product = picks[(n * 3 + k * 4) % picks.length];
            if (items.some((line) => String(line.productId) === String(product._id))) continue;
            const quantity = 1 + (k % 2);
            items.push({
                productId: product._id, name: product.name, nameAr: product.nameAr ?? null, image: product.image,
                basePrice: product.price, selections: [], unitPrice: product.price, quantity, lineTotal: product.price * quantity,
            });
        }
        const totalBefore = items.reduce((sum, line) => sum + line.lineTotal, 0);
        // طلب الاستلام من الفرع مالوش رسوم توصيل ولا عنوان.
        const deliveryFee = spec.pickup ? 0 : zone.fee;
        const totalPrice = totalBefore + deliveryFee + spec.tip;
        const placed = plusMinutes(new Date(), -spec.minutesAgo);
        const accepted = plusMinutes(placed, 1);
        const readyAt = plusMinutes(placed, entry.prep);
        const pickedUpAt = plusMinutes(readyAt, 3);
        const timeline = [{ status: "pending", at: placed, byRole: "customer" }];
        if (spec.status !== "pending") timeline.push({ status: "processing", at: accepted, byRole: "vendor" });
        if (spec.status === "ready" || spec.status === "out_for_delivery") timeline.push({ status: "ready", at: readyAt, byRole: "vendor" });
        if (spec.status === "out_for_delivery") timeline.push({ status: "out_for_delivery", at: pickedUpAt, byRole: "driver" });

        const order = await Order.create({
            userId: spec.owner._id,
            restaurantId: entry.restaurant._id,
            restaurantName: entry.name,
            restaurantNameAr: entry.nameAr,
            branchId: entry.branch._id,
            branchName: entry.branch.name,
            branchNameAr: entry.branch.nameAr,
            items,
            totalBefore, discount: 0, deliveryFee, tip: spec.tip, totalPrice,
            currency: "EGP",
            fulfillment: spec.pickup ? "pickup" : "delivery",
            contactPhone: spec.owner.phone,
            branchAddress: { line1: entry.branch.address.line1, area: entry.branch.address.area, city: "Cairo", ...arabicAddress(entry.branch.address), location: { lat: 30.0626, lng: 31.2197 } },
            branchPhone: "+201000000005",
            ...(spec.pickup
                ? {}
                : {
                      deliveryAddress: {
                          label: "home", line1: address.line1, area: address.area, areaAr: "الزمالك", city: address.city, cityAr: "القاهرة",
                          zoneId: zone._id, zoneName: zone.name, zoneNameAr: zone.nameAr ?? "الزمالك", phone: spec.owner.phone,
                      },
                  }),
            etaMinutes: entry.prep + (spec.pickup ? 0 : 20),
            estimatedDeliveryAt: plusMinutes(placed, entry.prep + (spec.pickup ? 0 : 20)),
            paymentMethod: spec.payment,
            paymentStatus: spec.payment === "card" ? "paid" : "unpaid",
            ...(spec.payment === "card" ? { cardCharged: totalPrice } : {}),
            orderStatus: spec.status,
            timeline,
            ...(spec.driver && !spec.pickup ? { delivery: { driverId: users.driver._id, driverName: "demodriver", assignedAt: plusMinutes(placed, entry.prep - 4), assignedBy: "vendor", ...(spec.status === "out_for_delivery" ? { pickedUpAt } : {}) } } : {}),
            idempotencyKey: `demo-live-${n}`,
            placedAt: placed,
        });
        await Order.updateOne({ _id: order._id }, { $set: { createdAt: placed, updatedAt: placed } }, { timestamps: false });
        live += 1;
    }

    console.log(`\nالبيانات التجريبية جاهزة: ${restaurants.length} مطاعم، ${RESTAURANTS.reduce((n, r) => n + r.dishes.length, 0)} طبق، ${created} طلب مكتمل، ${live} طلب شغال. كلمة السر للكل: ${PASSWORD}`);
    for (const { role, userName, email } of ACCOUNTS) console.log(`  ${role.padEnd(8)}  ${userName.padEnd(12)}  ${email}`);
    console.log(`  مفضلة ${ACCOUNTS.find((a) => a.role === "customer").email}: ${savedRestaurants} مطاعم و ${savedDishes} أطباق`);
}

main()
    .catch((error) => {
        console.error("seed-demo failed:", error.message);
        process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
