export type FieldType =
  | "text"
  | "number"
  | "boolean"
  | "select"
  | "searchableSelect"
  | "tags"
  | "reference"
  | "placeAutocomplete"
  | "textarea"
  | "richtext"
  | "localizedText"
  | "localizedTextarea"
  | "localizedRichtext"
  | "localizedOptions"
  | "image"
  | "datetime"
  | "password";

export type Lang = "en" | "ru" | "lt";

const timeZones: string[] = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? ["Europe/Vilnius"];

export type FieldConfig = {
  name: string;
  label: string;
  type: FieldType;
  options?: string[];
  source?: "mosques";
  required?: boolean;
  showWhen?: { field: string; equals: unknown };
  min?: number;
  max?: number;
  step?: number;
  helperText?: string;
};

export type ResourceConfig = {
  title: string;
  endpoint: string;
  columns: string[];
  fields: FieldConfig[];
  defaults: Record<string, unknown>;
  filters?: FieldConfig[];
  languages?: Lang[];
};

export const restaurantFoodCategories = [
  "Burger", "Shawarma", "Biryani", "Pizza", "Pasta", "Egyptian food", "Plov", "Shashlik",
  "Kebab", "Grill", "Middle Eastern", "Turkish", "Indian", "Pakistani", "Central Asian",
  "Lebanese", "Syrian", "Afghan", "Uzbek", "Mediterranean", "Seafood", "Steakhouse",
  "Breakfast", "Bakery", "Desserts", "Vegetarian"
];

export const lithuanianCities = [
  "Vilnius", "Kaunas", "Klaipėda", "Šiauliai", "Panevėžys", "Alytus", "Marijampolė",
  "Mažeikiai", "Jonava", "Utena", "Kėdainiai", "Tauragė", "Telšiai", "Ukmergė",
  "Visaginas", "Palanga", "Plungė", "Kretinga", "Šilutė", "Radviliškis", "Druskininkai",
  "Gargždai", "Rokiškis", "Biržai", "Kuršėnai", "Elektrėnai", "Jurbarkas", "Garliava",
  "Vilkaviškis", "Raseiniai", "Anykščiai", "Lentvaris", "Grigiškės", "Prienai", "Joniškis",
  "Kelmė", "Varėna", "Kaišiadorys", "Pasvalys", "Kupiškis", "Zarasai", "Skuodas",
  "Kazlų Rūda", "Širvintos", "Molėtai", "Šalčininkai", "Trakai", "Naujoji Akmenė",
  "Švenčionys", "Ignalina", "Pakruojis", "Lazdijai", "Rietavas", "Birštonas", "Nida"
];

export const resources: Record<string, ResourceConfig> = {
  "quiz-questions": {
    title: "Quiz Questions",
    endpoint: "/api/admin/quiz-questions",
    columns: ["question", "category", "isActive"],
    defaults: {
      question: { en: "", ru: "" },
      options: { en: ["", "", "", ""], ru: ["", "", "", ""] },
      explanation: { en: "", ru: "" },
      category: "fiqh",
      isActive: true,
      correctIndex: 0
    },
    fields: [
      { name: "category", label: "Category", type: "select", options: ["aqeedah", "fiqh", "seerah", "quran", "hadith"], required: true },
      { name: "question", label: "Question", type: "localizedTextarea", required: true },
      { name: "options", label: "Answer options", type: "localizedOptions", required: true },
      { name: "correctIndex", label: "Correct answer index", type: "select", options: ["0", "1", "2", "3"], required: true },
      { name: "explanation", label: "Explanation", type: "localizedTextarea", required: true },
      { name: "isActive", label: "Active", type: "boolean" }
    ],
    filters: [
      { name: "category", label: "Category", type: "select", options: ["aqeedah", "fiqh", "seerah", "quran", "hadith"] }
    ]
  }
};
