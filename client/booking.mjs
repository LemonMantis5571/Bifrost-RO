// The party booking board's numbers. A board entry names its place as a 16-bit number the server keeps but never
// reads (party_booking_register in rAthena's party.cpp). The original client numbered places from a list of its
// own; Bifrost numbers them by their place in the host's sorted table of map names (maps.json), which every player
// of one host shares, and 0 is "anywhere".

/** The board's number for map `name` among `maps` (the table's names), or 0 when it is not one of them. */
export function bookingMapId(maps, name) {
  const sorted = [...maps].sort()
  const at = sorted.indexOf(String(name ?? "").toLowerCase().replace(/[.]gat$/, ""))
  return at < 0 ? 0 : at + 1
}

/** The map a board number stands for, or undefined for 0 or a number past the table. */
export function bookingMapName(maps, id) {
  return id > 0 ? [...maps].sort()[id - 1] : undefined
}

// The jobs a party can ask for, in the order the original game's job tree goes: the first jobs, the second jobs
// (2-1, then 2-2), their transcendent forms, and the expanded classes of Pre-Renewal. Ids are rAthena's.
export const bookingJobs = Object.freeze([
  1, 2, 3, 4, 5, 6,
  7, 9, 11, 8, 10, 12, 14, 16, 19, 20, 15, 18, 17,
  4008, 4010, 4012, 4009, 4011, 4013, 4015, 4017, 4020, 4021, 4016, 4019, 4018,
  23, 4046, 4047, 4049, 24, 25,
])

// MAX_PARTY_BOOKING_JOBS and MAX_PARTY_BOOKING_RESULTS in rAthena's party.hpp.
export const bookingJobLimit = 6
export const bookingPageSize = 10
