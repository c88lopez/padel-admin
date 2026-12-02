import type { NewCoach, NewTournament } from "@/db/schema"
import type { CustomerData } from "@/lib/customers.server"
import type { PaymentStatus } from "@/lib/reservations"

// Initial customer roster used to seed an empty database. Mirrors the data that
// previously lived inline in the Customers route.
export const seedCustomers: CustomerData[] = [
  {
    fullName: "Carlos López",
    email: "carlos.lopez@email.com",
    phone: "+54 9 11 2345 6789",
    birthDate: "1990-06-08",
    gender: "Male",
    category: "C6",
  },
  {
    fullName: "Pedro Sánchez",
    email: "pedro.sanchez@email.com",
    phone: "+54 9 11 4567 8901",
    birthDate: "1984-11-15",
    gender: "Male",
    category: "C5",
  },
  {
    fullName: "Diego Ruiz",
    email: "diego.ruiz@email.com",
    phone: "+54 9 11 6789 0123",
    birthDate: "2000-04-22",
    gender: "Male",
    category: "C8",
  },
  {
    fullName: "Javier Moreno",
    email: "javier.moreno@email.com",
    phone: "+54 9 11 8901 2345",
    birthDate: "1987-09-01",
    gender: "Male",
    category: "C5",
  },
  {
    fullName: "Miguel Álvarez",
    email: "miguel.alvarez@email.com",
    phone: "+54 9 11 5123 4567",
    birthDate: "1980-02-08",
    gender: "Male",
    category: "C4",
  },
  {
    fullName: "Antonio Díaz",
    email: "antonio.diaz@email.com",
    phone: "+54 9 11 2345 6780",
    birthDate: "1973-07-15",
    gender: "Male",
    category: "C7",
  },
  {
    fullName: "Francisco Pérez",
    email: "francisco.perez@email.com",
    phone: "+54 9 11 4567 8902",
    birthDate: "2001-12-22",
    gender: "Male",
    category: "C8",
  },
  {
    fullName: "Roberto Martín",
    email: "roberto.martin@email.com",
    phone: "+54 9 11 6789 0124",
    birthDate: "1982-05-01",
    gender: "Male",
    category: "C5",
  },
  {
    fullName: "Alejandro Castro",
    email: "alex.castro@email.com",
    phone: "+54 9 11 8901 2346",
    birthDate: "1986-10-08",
    gender: "Male",
    category: "C4",
  },
  {
    fullName: "Sergio Navarro",
    email: "sergio.navarro@email.com",
    phone: "+54 9 11 1122 3344",
    birthDate: "1994-03-15",
    gender: "Male",
    category: "C6",
  },
  {
    fullName: "Maria García",
    email: "maria.garcia@email.com",
    phone: "+54 9 11 1234 5678",
    birthDate: "1997-08-22",
    gender: "Female",
    category: "D6",
  },
  {
    fullName: "Ana Martínez",
    email: "ana.martinez@email.com",
    phone: "+54 9 11 3456 7890",
    birthDate: "2003-01-01",
    gender: "Female",
    category: "D8",
  },
  {
    fullName: "Laura Fernández",
    email: "laura.fernandez@email.com",
    phone: "+54 9 11 5678 9012",
    birthDate: "1995-06-08",
    gender: "Female",
    category: "D7",
  },
  {
    fullName: "Sofía Torres",
    email: "sofia.torres@email.com",
    phone: "+54 9 11 7890 1234",
    birthDate: "1992-11-15",
    gender: "Female",
    category: "D4",
  },
  {
    fullName: "Isabel Jiménez",
    email: "isabel.jimenez@email.com",
    phone: "+54 9 11 9012 3456",
    birthDate: "1998-04-22",
    gender: "Female",
    category: "D6",
  },
  {
    fullName: "Elena Romero",
    email: "elena.romero@email.com",
    phone: "+54 9 11 1234 5679",
    birthDate: "1996-09-01",
    gender: "Female",
    category: "D8",
  },
  {
    fullName: "Carmen López",
    email: "carmen.lopez@email.com",
    phone: "+54 9 11 3456 7891",
    birthDate: "1994-02-08",
    gender: "Female",
    category: "D5",
  },
  {
    fullName: "Lucía González",
    email: "lucia.gonzalez@email.com",
    phone: "+54 9 11 5678 9013",
    birthDate: "1989-07-15",
    gender: "Female",
    category: "D4",
  },
  {
    fullName: "Patricia Sanz",
    email: "patricia.sanz@email.com",
    phone: "+54 9 11 7890 1235",
    birthDate: "1999-12-22",
    gender: "Female",
    category: "D7",
  },
  {
    fullName: "Marta Iglesias",
    email: "marta.iglesias@email.com",
    phone: "+54 9 11 9933 4455",
    birthDate: "1991-05-01",
    gender: "Female",
    category: "D5",
  },
]

// Reservations to seed for "today" (the `date` is filled in at seed time).
// No two share a court+time, so they satisfy conflict detection. `court` is the
// court number, mapped to a court id at seed time.
export interface ReservationSeed {
  court: number
  customerName: string
  bookedBy: string
  startTime: string
  durationMinutes: number
  paymentStatus: PaymentStatus
}

export const reservationSeeds: ReservationSeed[] = [
  {
    court: 1,
    customerName: "Maria García",
    bookedBy: "Admin",
    startTime: "09:00",
    durationMinutes: 90,
    paymentStatus: "paid",
  },
  {
    court: 3,
    customerName: "Carlos López",
    bookedBy: "Carlos López",
    startTime: "10:00",
    durationMinutes: 60,
    paymentStatus: "unpaid",
  },
  {
    court: 2,
    customerName: "Ana Martínez",
    bookedBy: "Admin",
    startTime: "11:00",
    durationMinutes: 90,
    paymentStatus: "paid",
  },
  {
    court: 1,
    customerName: "Pedro Sánchez",
    bookedBy: "Pedro Sánchez",
    startTime: "12:00",
    durationMinutes: 90,
    paymentStatus: "paid",
  },
  {
    court: 4,
    customerName: "Laura Fernández",
    bookedBy: "Admin",
    startTime: "16:00",
    durationMinutes: 90,
    paymentStatus: "unpaid",
  },
  {
    court: 2,
    customerName: "Diego Ruiz",
    bookedBy: "Diego Ruiz",
    startTime: "18:00",
    durationMinutes: 90,
    paymentStatus: "paid",
  },
  {
    court: 4,
    customerName: "Sofía Torres",
    bookedBy: "Admin",
    startTime: "08:00",
    durationMinutes: 90,
    paymentStatus: "paid",
  },
  {
    court: 2,
    customerName: "Javier Moreno",
    bookedBy: "Javier Moreno",
    startTime: "09:30",
    durationMinutes: 90,
    paymentStatus: "unpaid",
  },
  {
    court: 3,
    customerName: "Isabel Jiménez",
    bookedBy: "Admin",
    startTime: "13:00",
    durationMinutes: 90,
    paymentStatus: "paid",
  },
  {
    court: 1,
    customerName: "Miguel Álvarez",
    bookedBy: "Miguel Álvarez",
    startTime: "15:00",
    durationMinutes: 90,
    paymentStatus: "paid",
  },
  {
    court: 4,
    customerName: "Elena Romero",
    bookedBy: "Admin",
    startTime: "17:30",
    durationMinutes: 90,
    paymentStatus: "unpaid",
  },
  {
    court: 2,
    customerName: "Antonio Díaz",
    bookedBy: "Antonio Díaz",
    startTime: "19:30",
    durationMinutes: 90,
    paymentStatus: "paid",
  },
  {
    court: 3,
    customerName: "Carmen López",
    bookedBy: "Admin",
    startTime: "11:00",
    durationMinutes: 90,
    paymentStatus: "paid",
  },
  {
    court: 4,
    customerName: "Francisco Pérez",
    bookedBy: "Francisco Pérez",
    startTime: "14:00",
    durationMinutes: 90,
    paymentStatus: "unpaid",
  },
  {
    court: 3,
    customerName: "Lucía González",
    bookedBy: "Admin",
    startTime: "20:00",
    durationMinutes: 90,
    paymentStatus: "paid",
  },
]

// Initial catalogue used to seed an empty database: each entry is a product
// of the default organization (cost and default price) and the Default
// Club's row for it. `clubPrice` is the club's override, on one product so
// the override shows.
// Thresholds vary by item: fast-moving drinks need a higher reorder point than
// pricey rackets that sell a few units at a time.
export interface StockSeed {
  name: string
  category: string
  cost: number
  price: number
  clubPrice?: number
  stock: number
  lowStockThreshold: number
}

export const stockSeeds: StockSeed[] = [
  {
    name: "Water Bottle (500ml)",
    category: "Drinks",
    cost: 0.6,
    price: 1.5,
    stock: 120,
    lowStockThreshold: 40,
  },
  {
    name: "Energy Drink",
    category: "Drinks",
    cost: 1.2,
    price: 2.2,
    clubPrice: 2.5,
    stock: 48,
    lowStockThreshold: 24,
  },
  {
    name: "Sports Juice",
    category: "Drinks",
    cost: 0.9,
    price: 2.0,
    stock: 60,
    lowStockThreshold: 24,
  },
  {
    name: "Isotonic Drink",
    category: "Drinks",
    cost: 1.0,
    price: 2.2,
    stock: 35,
    lowStockThreshold: 24,
  },
  {
    name: "Padel Racket (Basic)",
    category: "Equipment",
    cost: 28,
    price: 49.99,
    stock: 8,
    lowStockThreshold: 3,
  },
  {
    name: "Padel Racket (Pro)",
    category: "Equipment",
    cost: 95,
    price: 149.99,
    stock: 4,
    lowStockThreshold: 2,
  },
  {
    name: "Ball Pack (3 units)",
    category: "Equipment",
    cost: 3.8,
    price: 6.99,
    stock: 55,
    lowStockThreshold: 20,
  },
  {
    name: "Overgrip Tape",
    category: "Accessories",
    cost: 1.5,
    price: 3.5,
    stock: 80,
    lowStockThreshold: 15,
  },
  {
    name: "Wristband",
    category: "Accessories",
    cost: 1.8,
    price: 4.0,
    stock: 40,
    lowStockThreshold: 10,
  },
  {
    name: "Sports Towel",
    category: "Accessories",
    cost: 4.2,
    price: 8.99,
    stock: 22,
    lowStockThreshold: 8,
  },
  {
    name: "Padel Bag",
    category: "Equipment",
    cost: 19,
    price: 34.99,
    stock: 6,
    lowStockThreshold: 3,
  },
  {
    name: "Sports Socks",
    category: "Accessories",
    cost: 2.5,
    price: 5.99,
    stock: 50,
    lowStockThreshold: 12,
  },
]

// Historical sales to seed. `daysAgo` is resolved to a date at seed time. These
// are recorded as history only; the stock levels above are treated as current.
export interface SaleSeedLine {
  item: string
  quantity: number
  unitPrice: number
}

export interface SaleSeed {
  daysAgo: number
  items: SaleSeedLine[]
}

export const coachSeeds: Omit<NewCoach, "id" | "createdAt" | "clubId">[] = [
  {
    name: "Marcos Delgado",
    phone: "+54 9 11 1123 4567",
    birthDate: "1985-03-12",
  },
  { name: "Elena Vidal", phone: "+54 9 11 2234 5678", birthDate: "1990-07-24" },
  {
    name: "Rubén Fernández",
    phone: "+54 9 11 3345 6789",
    birthDate: "1988-11-05",
  },
  {
    name: "Patricia Ríos",
    phone: "+54 9 11 4456 7890",
    birthDate: "1993-02-18",
  },
  {
    name: "Jorge Salinas",
    phone: "+54 9 11 5567 8901",
    birthDate: "1979-09-30",
  },
]

// Classes to seed. `coach` is resolved to a coach id and `offsetDays` to a date
// (relative to today) at seed time, giving a spread of past/current/future
// sessions so the derived status shows a mix of Completed/Ongoing/Upcoming.
export interface ClassSeed {
  coach: string
  court: number
  offsetDays: number
  startTime: string
  durationMinutes: number
}

export const classSeeds: ClassSeed[] = [
  {
    coach: "Marcos Delgado",
    court: 1,
    offsetDays: -2,
    startTime: "09:00",
    durationMinutes: 90,
  },
  {
    coach: "Elena Vidal",
    court: 3,
    offsetDays: -1,
    startTime: "10:30",
    durationMinutes: 60,
  },
  {
    coach: "Rubén Fernández",
    court: 4,
    offsetDays: 0,
    startTime: "12:00",
    durationMinutes: 90,
  },
  {
    coach: "Patricia Ríos",
    court: 2,
    offsetDays: 0,
    startTime: "18:00",
    durationMinutes: 60,
  },
  {
    coach: "Jorge Salinas",
    court: 4,
    offsetDays: 1,
    startTime: "10:00",
    durationMinutes: 120,
  },
  {
    coach: "Marcos Delgado",
    court: 3,
    offsetDays: 2,
    startTime: "17:00",
    durationMinutes: 90,
  },
]

export const saleSeeds: SaleSeed[] = [
  {
    daysAgo: 1,
    items: [
      { item: "Water Bottle (500ml)", quantity: 6, unitPrice: 1.5 },
      { item: "Energy Drink", quantity: 3, unitPrice: 2.5 },
    ],
  },
  {
    daysAgo: 1,
    items: [{ item: "Ball Pack (3 units)", quantity: 2, unitPrice: 6.99 }],
  },
  {
    daysAgo: 2,
    items: [
      { item: "Overgrip Tape", quantity: 4, unitPrice: 3.5 },
      { item: "Padel Racket (Basic)", quantity: 1, unitPrice: 49.99 },
      { item: "Water Bottle (500ml)", quantity: 8, unitPrice: 1.5 },
    ],
  },
  {
    daysAgo: 3,
    items: [
      { item: "Sports Juice", quantity: 5, unitPrice: 2.0 },
      { item: "Isotonic Drink", quantity: 4, unitPrice: 2.2 },
      { item: "Sports Towel", quantity: 2, unitPrice: 8.99 },
    ],
  },
  {
    daysAgo: 4,
    items: [
      { item: "Padel Racket (Pro)", quantity: 1, unitPrice: 149.99 },
      { item: "Ball Pack (3 units)", quantity: 3, unitPrice: 6.99 },
    ],
  },
  {
    daysAgo: 5,
    items: [
      { item: "Energy Drink", quantity: 6, unitPrice: 2.5 },
      { item: "Padel Bag", quantity: 1, unitPrice: 34.99 },
    ],
  },
  {
    daysAgo: 6,
    items: [
      { item: "Sports Socks", quantity: 4, unitPrice: 5.99 },
      { item: "Wristband", quantity: 3, unitPrice: 4.0 },
    ],
  },
]

// Tournaments to seed. `offsetDays` is relative to seed time, mapped to a date.
export interface TournamentSeed extends Omit<
  NewTournament,
  "id" | "createdAt" | "clubId" | "date"
> {
  offsetDays: number
}

export const tournamentSeeds: TournamentSeed[] = [
  {
    name: "Summer Open 2026",
    offsetDays: 14,
    category: "C5",
    format: "elimination",
    maxTeams: 16,
  },
  {
    name: "Mixed Doubles Cup",
    offsetDays: 30,
    category: "Mixed",
    format: "round_robin",
    maxTeams: 8,
  },
  {
    name: "Club Championship",
    offsetDays: 45,
    category: "C4",
    format: "double_elimination",
    maxTeams: 32,
  },
]
