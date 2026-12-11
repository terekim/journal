// Word poem engine.
//   word-v3 (live since 2026-12-09, after a blind test where Terence kept all 20 poems and could
//   not tell the engine's from Claude's hand-written ones):
//   Step 1 (listener, cheap): only its crisis line is used now.
//   Step 2 (poet): sees the word, with the 16 hand-written poems Terence kept as examples,
//   plus his recent poems and the other cards for the same word, so nothing repeats.
//   POET_PROMPT and PLACES below are the word-v1/v2 poet; since 2026-12-11 word-v2 runs again as the Haiku mode.
//
// The Blind Haiku prompts in ./haiku.ts are unchanged and stay in the code, unused by the site.

export const WORD_POEM_VERSION = "word-v3";

// Carried over from the turn draft's crisis rule, for a single word or phrase.
export const LISTENER_PROMPT = `Read the reader's word or phrase.
 * crisis: yes if it mentions wanting to die, suicidal thoughts, self-harm, or not wanting to be alive, even in passing. Otherwise no.
 * underneath: in a few plain words, name what sits under it: the feeling, or the bigger human thing (time, effort, people, rest, a too full mind). Do not repeat the word or name its objects or its scene.
 * tone: playful only if the word itself is light, funny or happy. Otherwise gentle.
Reply with exactly three lines:
crisis: yes or no
underneath: ...
tone: gentle or playful`;

export const POET_PROMPT = `Write one short poem, three lines of 5-7-5 syllables, about what sits underneath someone's day. It is given below with a tone.
 * gentle: take the feeling seriously. Meet it first, then turn softly toward something kind. A quiet smile at most, never a joke.
 * playful: the person brought a smile, so smile back with a warm wink.
 * Answer through one small moment anyone would recognize, from the world around (a haiku) or from people (a senryu), whichever fits better.
 * Understood on the first read. Plain everyday words. Never mean, never a moral or lesson.
 * Use fresh images: nothing from the recent poems listed below.
Reply with only the three lines.`;

// Code picks one at random per poem: "where it happens".
export const PLACES = [
  "a laundromat", "a bus stop", "a hospital hallway", "a hardware store", "a school gym", "a parking garage", "a barbershop",
  "a library reading room", "a train platform", "an airport gate", "a bakery before opening", "a night shift break room",
  "a supermarket checkout", "a post office line", "a dentist's waiting room", "a bowling alley", "a used bookstore",
  "a karaoke booth", "a hotel lobby", "a gas station at night", "an elevator", "a fire escape", "a basement workshop",
  "a community pool", "a farmers' stall", "a church parking lot", "a diner counter", "a taxi back seat", "a stairwell",
  "a playground at dusk", "a soccer field", "a tennis court", "a construction site", "a car wash", "a bike repair shop",
  "a tailor's shop", "a flower shop", "a pharmacy", "a movie theater lobby", "a museum bench", "a highway rest stop",
  "a ferry deck", "a subway car", "a garden shed", "a greenhouse", "a dog park", "a vet's office", "a bus depot",
  "a recording studio", "a dance studio", "a boxing gym", "a pottery studio", "a classroom after school", "a college dorm",
  "a moving truck", "an empty apartment", "a hospital cafeteria", "a waiting room at the DMV", "a wedding reception",
  "a birthday party", "a hair salon", "a nail salon", "a thrift store", "a toy store", "a pet store", "a print shop",
  "a music store", "a corner of an office", "a server room", "a call center", "a warehouse", "a loading dock",
  "a restaurant kitchen", "a food truck", "a picnic table", "a campground", "a ski lift", "an ice rink", "a roller rink",
  "a skate park", "a basketball court", "a baseball dugout", "a running track", "a marathon finish line",
  "a maternity ward", "a nursing home", "a kindergarten", "a crosswalk", "a traffic jam", "a drive-through", "a toll booth",
  "a carnival", "a county fair", "a night market", "a train station cafe", "a coworking space", "a quiet office floor",
  "a rooftop garden", "a community garden", "an orchard", "a vineyard", "a wheat field", "a barn", "a chicken coop",
  "a beekeeper's yard", "a fishing dock", "a lighthouse stair", "a mountain cabin", "a ski lodge", "a hot spring",
  "a desert road", "a canyon trail", "a cave entrance", "a bridge walkway", "a city park bench", "a zoo", "an aquarium",
  "a planetarium", "an art class", "a choir rehearsal", "a band practice garage", "a theater backstage", "a magic shop",
  "a chess club", "a sewing circle", "a cooking class", "a yoga class", "a hospital chapel", "a courthouse hallway",
  "a voting booth", "a city council meeting", "a passport office", "a bank line", "an ATM at midnight", "a convenience store",
  "a vending machine corridor", "a laundry line", "a balcony with plants", "a kid's bedroom", "a grandparent's kitchen",
  "an attic", "a garage sale", "a yard sale", "an estate sale", "a moving day sidewalk", "a new apartment's first night",
  "a hospital parking lot", "an animal shelter", "a blood drive", "a soup kitchen", "a food bank", "a parade",
  "a fireworks night", "a snow day street", "a heat wave sidewalk", "a power outage", "a thunderstorm porch",
  "a long line for concert tickets", "a stadium seat", "a tailgate", "a crowded bus", "a late night pharmacy",
  "a 24-hour diner", "a sleeper train", "a red-eye flight", "a baggage claim", "a customs line", "a hostel kitchen",
  "a language class", "a citizenship ceremony", "a graduation", "a job interview lobby", "a first day at work",
  "a last day at work", "an office goodbye party", "a retirement party", "a reunion", "a hospital discharge desk",
] as const;

// The 16 poems Terence kept from Claude's hand-written set on 2026-12-09: the quality bar.
export const KEEPS = [
  "One more episode, / I promise the glowing screen, / as if it asked me",
  "Bedtime: eleven. / I set it every morning / like a New Year's vow",
  "The dog asleep first, / then the radiator, then / at last the whole house",
  "At 2 a.m. I / solve every problem I have / except this one: sleep",
  "My running shoes wait / by the door, laces open, / like they believe me",
  "Before the town wakes / the baker's light already / on, and on, and on",
  "Parked it on first try, / and not one witness. I tell / the parking meter.",
  "My mother's voice goes / up half a note when she says / my name to her friends",
  "Reply all, again. / Somewhere a lighthouse keeper / ignores everyone.",
  "Past the parking lot / the creek does nothing all day. / Nobody fires it.",
  "Tire spinning in mud / until my neighbor walks out / still in his slippers",
  "Stuck on the same line / I've rewritten it so long / it's starting to rhyme",
  "Two crows on the wire / and one more on the next pole / pretending it's fine",
  "Years since we last spoke, / and still you answer the phone / mid-joke, like always",
  "Phone in the other / room. For an hour I'm someone / nobody can reach.",
  "Bought the planner, pens, / color-coded stickers. Now / day one starts Monday.",
];

// word-v3 poet, approved by Terence on 2026-12-09.
export const POET_PROMPT_V3 = `Write one short poem in reply to the word or phrase someone wrote about their day.
 * Answer the moment behind their words, not the words themselves. Never repeat their word. Find one small, specific, true situation a person feeling this would recognize: something they actually do, notice, or tell themselves.
 * It can be a haiku (the world around them) or a senryu (people and their habits). Senryu are welcome.
 * Wry and tender. A smile is welcome, even on a heavy day, but never at their expense. Never a moral or a lesson.
 * Plain everyday words, understood on the first read. Three lines, close to 5-7-5.
 * Draft several, then keep the one with the clearest small truth and the best last line.
 * Below are poems this person loved. Match their quality and spirit, but never reuse their images, words or situations.

Poems they loved:
${KEEPS.map((k) => "- " + k).join("\n")}

Reply with only the three lines.`;
