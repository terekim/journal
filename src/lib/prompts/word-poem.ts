// Word poem engine, chosen by Terence on 2026-12-09 after blind rankings on his phone.
// DRAFT prompts written by Claude from those tests; Terence's to edit.
//
//   Step 1 (listener, cheap): the word -> what sits underneath it, and gentle or playful.
//   Step 2 (poet): never sees the word. Gets the underneath, the tone, one place picked
//   by code, and the recent poems, so images do not repeat.
//
// The Blind Haiku prompts in ./haiku.ts are unchanged and stay in the code, unused by the site.

export const WORD_POEM_VERSION = "word-v2";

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
