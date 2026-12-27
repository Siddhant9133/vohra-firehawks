/**
 * The Supabase project that keeps the bookings of the website on GitHub Pages (see "GitHub Pages" in README.md).
 * Both values are made to be public: the database only answers what supabase/setup.sql allows.
 * Never put the secret or service_role key here. While these are empty, the website says that booking opens soon.
 */
const PROJECT_URL = 'https://pllngzwttqmmkqjpotxi.supabase.co'
const PUBLISHABLE_KEY = 'sb_publishable_I7uL3EMlxpINhaUK3z4FMg_CElWNv53'

export const cloud = {
  url: import.meta.env?.VITE_CLOUD_URL || PROJECT_URL,
  key: import.meta.env?.VITE_CLOUD_KEY || PUBLISHABLE_KEY,
}
