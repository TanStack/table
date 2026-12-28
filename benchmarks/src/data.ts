export interface Person {
  id: number
  name: string
  code: string
  score: number
  team: string
  region: string
  status: string
  tags: Array<string>
  createdAt: Date
  subRows?: Array<Person>
}

const first = ['Olivia', 'liam', 'Emma', 'Noah', 'AMELIA', 'oliver', 'Sophia']
const last = ['Smith', 'johnson', 'Williams', 'Brown', 'garcia', 'Miller']
const statuses = ['active', 'pending', 'archived', 'review']
const tags = ['red', 'green', 'blue', 'black', 'white']
const start = Date.UTC(2020, 0, 1)

/** Seeded, so every version and every run gets the same data (mulberry32). */
export function makeRandom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Makes `count` rows in total. `children` gives the number of sub-rows at each
 * level, so `[4, 2]` nests three levels deep.
 */
export function makePeople(count: number, children: Array<number> = []) {
  const random = makeRandom(4242)
  const int = (max: number) => Math.floor(random() * max)
  const pick = <T>(list: Array<T>) => list[int(list.length)]
  let id = 0
  const make = (level: number): Person => {
    const person: Person = {
      id: id++,
      name: `${pick(first)} ${pick(last)} ${int(1e6)}`,
      code: `Item-${int(50_000)}`,
      score: int(1e5) / 10,
      team: `team-${int(40)}`,
      region: `region-${int(8)}`,
      status: pick(statuses),
      tags: [pick(tags), pick(tags)],
      createdAt: new Date(start + int(1e9) * 100),
    }
    if (children[level]) {
      person.subRows = []
      for (let i = 0; i < children[level] && id < count; i++) {
        person.subRows.push(make(level + 1))
      }
    }
    return person
  }
  const people: Array<Person> = []
  while (id < count) people.push(make(0))
  return people
}
