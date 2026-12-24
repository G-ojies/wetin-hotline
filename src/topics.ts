// The situations people call about most. When a call matches one, its core sections are always
// put in front of the model, so a frightened caller gets the basics right even if search ranks
// something else higher. Section ids are checked against the corpus by the tests.

export type Topic = { name: string; match: RegExp; sections: string[] };

export const TOPICS: Topic[] = [
  {
    name: 'arrest',
    match: /\b(arrest|detain|detention|custody|cell|station|held|hold (?:me|him|her|my|am)|without (?:a )?charg|charg(?:e|ed|ing) (?:me|him|her|am)|carry (?:me|am|him|her|dem) go|lock (?:me|am|him|her) up|bail|remand|police|SARS|handcuff)/i,
    // liberty (silence, lawyer, court within 24 or 48 hours), told why, humane treatment,
    // police bail, no arrest in place of someone else, remedy if held too long
    sections: ['constitution:35', 'acja:6', 'police-act:35', 'acja:8', 'acja:30', 'acja:7', 'police-act:64'],
  },
  {
    name: 'search',
    match: /\b(search|check my phone|my phone|checkpoint|seize|seized|collect (?:my|am)|warrant)/i,
    sections: ['constitution:37', 'police-act:50', 'police-act:51', 'police-act:58'],
  },
  {
    name: 'child',
    match: /\b(child|children|pikin|my son|my daughter|school|teacher|headmaster|principal|student|pupil)\b/i,
    // dignity of the child (covers care by a parent or school authority), free primary education
    sections: ['child-rights:11', 'child-rights:15'],
  },
  {
    name: 'beating',
    match: /\b(beat|beating|slap|torture|flog|wound|injur|assault)/i,
    sections: ['constitution:34', 'police-act:37', 'acja:8'],
  },
  {
    name: 'tenancy',
    match: /\b(landlord|tenant|rent|evict|quit notice|notice to quit|pursue me|comot for (?:the )?house|lock (?:my|the) (?:shop|house|door)|agent)/i,
    sections: ['tenancy-lagos:13', 'tenancy-lagos:8', 'tenancy-lagos:4', 'tenancy-lagos:18', 'tenancy-lagos:37'],
  },
  {
    name: 'work',
    match: /\b(salary|wage|wages|pay me|paid|oga|boss|employer|sack|fired|dismiss|overtime|annual leave|sick leave|maternity|pregnan)/i,
    sections: ['labour-act:15', 'labour-act:11', 'labour-act:5', 'labour-act:13', 'labour-act:18', 'labour-act:54'],
  },
  {
    name: 'online',
    match: /\b(online|internet|social media|facebook|instagram|tiktok|whatsapp|twitter|post(?:ed|ing)? (?:my|am|me)|my (?:picture|pictures|photo|photos|video|videos|nude|number|data)|blackmail|harass|stalk|cyber|hack|impersonat|fake account)/i,
    // privacy, cyberstalking, consent for using personal data, complaint to the data protection commission
    sections: ['constitution:37', 'cybercrimes:24', 'ndpa:25', 'ndpa:46'],
  },
  {
    name: 'data',
    match: /\b(loan app|loan|lender|debt|my contacts|contact list|personal data|data protection|my (?:data|bvn|nin|details|information)|bvn|nin)\b/i,
    // fair and lawful processing, lawful basis, consent, complaint to the data protection commission
    sections: ['ndpa:24', 'ndpa:25', 'ndpa:26', 'ndpa:46', 'constitution:37'],
  },
];

export function pinnedSections(text: string): { topics: string[]; sections: string[] } {
  const topics = TOPICS.filter((t) => t.match.test(text));
  return { topics: topics.map((t) => t.name), sections: [...new Set(topics.flatMap((t) => t.sections))] };
}

// Cheap, instant signals so the call never waits on a model for the obvious things.
const PIDGIN = /\b(wetin|dey|wan|abeg|oga|una|dem|sabi|comot|wahala|na im|e don|no fit|i fit|make i|how far|abi|sef|o+)\b/i;
/** Pidgin grammar that English does not use: "no pay me", "don seize", "carry me go", "for house". */
const PIDGIN_GRAMMAR = /\b(no (pay|gree|give|answer|return|allow|let) (me|us|him|her|dem|am|una|my)|don (pay|carry|comot|collect|seize|beat|arrest|lock|pursue|sack|chop)|carry (me|am|us|him|her) go|for (house|station)\b(?! of)|i no (know|sabi|get|fit))\b/i;
export function looksPidgin(text: string): boolean {
  if (PIDGIN_GRAMMAR.test(text)) return true;
  return (text.match(new RegExp(PIDGIN, 'gi')) ?? []).length >= 1 && /\b(wetin|dey|wan|abeg|una|dem|sabi|comot|wahala|fit|make)\b/i.test(text);
}

export function looksGoodbye(text: string): boolean {
  const t = text.trim().toLowerCase().replace(/[.!?,]/g, '');
  return /^(ok(ay)?\s+)?(thank(s| you)( so much| very much)?\s*)?(bye( bye)?|goodbye|that'?s all|na im be that|i don hear|e do)$/.test(t) || /^(ok(ay)? )?(thank(s| you)[a-z ]*)?(bye( bye)?|goodbye)$/.test(t);
}
