// shadcn/ui's class-name helper: joins conditional classes and lets later Tailwind classes win over earlier ones.
import { type ClassValue, clsx } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
