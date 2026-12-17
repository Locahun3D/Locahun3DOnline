import { z } from "zod";
import { dataSaleFreePeriodSchema } from "./settings-schema";

export const PROPERTY_CATEGORIES = [
  "studio",
  "warehouse",
  "house",
  "school",
  "shop",
  "outdoor",
  "venue",
] as const;

export const PROPERTY_STATUSES = ["draft", "published", "archived"] as const;

/**
 * 1 件視聴で消費するトークン数。規模区分そのものとしても使われ、
 * TOKEN_COST_LABEL / DATA_SALE_PRICE のキーを兼ねる。
 * 段を増減するときはここだけ直せば型が全箇所に伝播する
 * （propertySchema の z.union は zod の都合でリテラルを並べているので合わせること）。
 */
export const TOKEN_COST_VALUES = [1, 2, 3, 10, 20] as const;
export type TokenCost = (typeof TOKEN_COST_VALUES)[number];


/**
 * Listing visibility:
 *   public        — anyone can see it in the catalog and open the detail page.
 *   confidential  — only NDA-signed production accounts (and admins) can see it.
 *                   倉庫裏・非公開スタジオ等。カタログにも出さない。
 */
export const PROPERTY_VISIBILITIES = ["public", "confidential"] as const;

/**
 * Per-splatItem access level:
 *   public     — anyone with a subscription can view this 3DGS file
 *   restricted — only production accounts with Team plan can view
 *                (バックヤード・搬入口・制御室・ライブ会場バックステージ・ドーム機材エリア等)
 *   nda_only   — NDA 締結済み制作会社のみ（ドーム/アリーナの詳細構造・天井リギング等）
 */
export const SPLAT_ACCESS_LEVELS = ["public", "restricted", "nda_only"] as const;
export type SplatAccessLevel = (typeof SPLAT_ACCESS_LEVELS)[number];

export const SPLAT_ACCESS_LABEL: Record<SplatAccessLevel, string> = {
  public: "制限なし（一般公開）",
  restricted: "制限あり（制作会社 Team プラン限定）",
  nda_only: "NDA 限定（機密構造・リギング情報を含む）",
};

// 3Dデータ販売ライセンス（TurboSquid風）。グレード順（利用範囲が狭い→広い順）で
// 並べる: editorial(報道・教育・個人限定) < indie(個人・年商1千万円未満の事業者、
// 自作作品への組込まで・2026-11-11追加) < standard(商用可・再配布不可) <
// extended(同梱・改変配布まで許諾) < custom(個別合意)。この配列順が
// license-options.ts のソート・管理画面のチェックボックス/既定選択プルダウンの
// 表示順すべてに反映される。
export const DATA_LICENSES = ["editorial", "indie", "standard", "extended", "custom"] as const;
export type DataLicense = (typeof DATA_LICENSES)[number];

export const DATA_LICENSE_LABEL: Record<DataLicense, string> = {
  standard: "標準ライセンス",
  editorial: "エディトリアル限定",
  indie: "インディーライセンス",
  extended: "拡張ライセンス",
  custom: "カスタム（要相談）",
};

export const DATA_LICENSE_DESC: Record<DataLicense, string> = {
  standard: "商用・非商用の制作物に利用可（1購入につき1案件まで）。データ自体の再配布・再販は不可。",
  editorial: "無料。報道・教育・個人利用に限定（1件の提供につき1案件まで）。広告等の商用利用は不可。公開時に権利表記が必要です。",
  // 2026-11-11 本人指定の文言（改行も本人の指定。表示側は whitespace-pre-line）。
  indie: "個人、または直近1年の売上が1,000万円未満の事業者向け（1購入につき1案件まで）\n収益化動画・同人/インディーゲーム・VRChatワールドなど商用利用可。\nアセットとしての再配布・再販は不可。権利表記は必須です。",
  extended: "利用できる案件数の制限なし。商用利用に加え、テンプレート/組込製品への同梱・改変配布を許諾。",
  custom: "利用範囲を個別に取り決め。購入前にお問い合わせください。",
};

/** インディーライセンスの権利表記（2026-11-11 必須化）。購入時に editorialRightsCredit 欄へ控える。 */
export const INDIE_RIGHTS_CREDIT = "3D scan: Locahun 3D（locahun3d.com）";

export const DATA_LICENSE_LABEL_EN: Record<DataLicense, string> = {
  standard: "Standard license",
  editorial: "Editorial only",
  indie: "Indie license",
  extended: "Extended license",
  custom: "Custom (by arrangement)",
};

export const DATA_LICENSE_DESC_EN: Record<DataLicense, string> = {
  standard: "Use in commercial & non-commercial productions (one project per purchase). Redistribution or resale of the data itself is not permitted.",
  editorial: "Free. Limited to news, education and personal use (one project per copy provided). Commercial use such as advertising is not permitted. A rights credit is required when published.",
  indie: "For individuals or businesses with revenue under JPY 10 million in the past 12 months (one project per purchase).\nCommercial use OK, including monetized videos, indie games and VRChat worlds.\nRedistributing or reselling the data as an asset is not permitted. A rights credit is required.",
  extended: "Unlimited number of projects. Commercial use plus bundling into templates / embedded products and modified redistribution.",
  custom: "Scope arranged individually. Please contact us before purchasing.",
};

/**
 * 購入画面でライセンスの違いを並べて見せるための可否表。
 *
 * ⚠ 出典は `/terms/data-download`（データ購入規約）。文言を変える時は必ず
 * 規約と一致させること。ここは規約の要約であって、規約より強い/弱い権利を
 * 与えるものではない。
 *   - 標準: 「映像・画像等の制作物を作成する利用に限られ、本データ自体を
 *     ソフトウェア製品に同梱して配布する利用は含みません」
 *   - 拡張: 「ゲーム・アプリケーション等のソフトウェア製品に組み込み…
 *     には拡張ライセンスが必要です」
 *   - 再配布・転売・貸与、AI学習利用は「一律禁止」ではなく「事前の個別
 *     合意（要相談）」で可能にする方針（2026-07-23改定）。案件により条件が
 *     大きく変わるため、標準/拡張/エディトリアルの全ティアで "ask" とし、
 *     購入前にお問い合わせいただく導線にする。当社としてはAI学習用途にも
 *     前向きで、将来的にはAI学習データのプラットフォーム化も視野に入れている
 *     （方針が「禁止」に見えると機会損失になるため、可否表の見え方を修正）。
 */
export type LicenseAllowance = "yes" | "no" | "ask";

export const DATA_LICENSE_MATRIX: {
  key: string;
  labelJa: string;
  labelEn: string;
  by: Record<DataLicense, LicenseAllowance>;
  /** 区分ごとの但し書き（「○」に条件が付くとき）。表のセルに小さく添える。 */
  notes?: Partial<Record<DataLicense, { ja: string; en: string }>>;
}[] = [
  {
    key: "production",
    labelJa: "映像・画像などの制作物に使う（商用可）",
    labelEn: "Use in film / image productions (commercial OK)",
    by: { standard: "yes", extended: "yes", custom: "ask", editorial: "no", indie: "yes" },
  },
  {
    // 規約 第2条6項: 標準以下は1購入につき1案件、拡張は案件数の制限なし（2026-11-06〜）。
    key: "multipleProjects",
    labelJa: "2つ目以降の案件にも使う",
    labelEn: "Use on more than one project",
    by: { standard: "no", extended: "yes", custom: "ask", editorial: "no", indie: "no" },
  },
  {
    key: "embedding",
    labelJa: "ゲーム・アプリ等への組込／テンプレートへの同梱・改変配布",
    labelEn: "Embedding in games & apps / bundling into templates",
    by: { standard: "no", extended: "yes", custom: "ask", editorial: "no", indie: "yes" },
    notes: { indie: { ja: "自作の作品への組込のみ", en: "Own works only" } },
  },
  {
    // 規約 第4条:「本データの第三者への再配布・転売・貸与」＝原則禁止だが、
    // 事前の書面許諾があれば可能（一律禁止ではなく要相談）。
    key: "resale",
    labelJa: "データ自体の再配布・転売・貸与",
    labelEn: "Redistributing, reselling or lending the data itself",
    by: { standard: "ask", extended: "ask", custom: "ask", editorial: "ask", indie: "ask" },
  },
  {
    // 規約 第4条:「機械学習・生成AIモデルの学習データとして利用する行為
    // （本サービスの事前の書面による許諾がある場合を除く）」＝原則禁止だが、
    // 事前の書面許諾があれば可能（一律禁止ではなく要相談）。
    key: "aiTraining",
    labelJa: "機械学習・生成AIの学習データとして使う",
    labelEn: "Using as training data for machine learning / generative AI",
    by: { standard: "ask", extended: "ask", custom: "ask", editorial: "ask", indie: "ask" },
  },
];

/** 可否表の下に出す補足。ライセンスを問わず効く条件を明示する。 */
export const DATA_LICENSE_MATRIX_NOTE_JA =
  "再配布・転売・貸与、AI学習利用は、いずれのライセンスも事前のご相談・個別合意が必要です。ご希望の場合はお気軽にお問い合わせください。本データには撮影対象の空間に写り込んだ第三者の看板・広告・ロゴ・美術品等が含まれる場合があります。制作物として公開・納品・配布する際は、ライセンス区分によらず、それらを削除・加工したうえでご利用ください（詳細はデータ購入規約第3条）。";
export const DATA_LICENSE_MATRIX_NOTE_EN =
  "Redistribution/resale and AI-training use require prior consultation and a separate agreement, regardless of license. Please contact us if you're interested. The data may include third-party signage, advertisements, logos, or artwork captured within the scanned space. Before publishing, delivering, or distributing any work you create, please remove or edit out such material — this applies to every license tier (see Article 3 of the data purchase terms for details).";

/**
 * 案件数の条件を入れた規約（2026-11-06 改定）の適用開始。これより前に同意した購入は、
 * 購入時の説明のまま表示する（規約 第9条2項: 購入済み分へ不利益に遡及しない）。
 * 領収書と利用規約テキストは過去の購入でも今の本文で再生成されるため、ここで出し分ける。
 */
export const LICENSE_PROJECT_LIMIT_FROM = "2026-11-05T15:00:00.000Z"; // 2026-11-06 00:00 JST

const DATA_LICENSE_DESC_BEFORE_PROJECT_LIMIT: Partial<Record<DataLicense, { ja: string; en: string }>> = {
  standard: {
    ja: "商用・非商用の制作物に利用可。データ自体の再配布・再販は不可。",
    en: "Use in commercial & non-commercial productions. Redistribution or resale of the data itself is not permitted.",
  },
  editorial: {
    ja: "無料。報道・教育・個人利用に限定。広告等の商用利用は不可。公開時に権利表記が必要です。",
    en: "Free. Limited to news, education and personal use. Commercial use such as advertising is not permitted. A rights credit is required when published.",
  },
  extended: {
    ja: "商用利用に加え、テンプレート/組込製品への同梱・改変配布を許諾。",
    en: "Commercial use plus bundling into templates / embedded products and modified redistribution.",
  },
};

/** 購入済みデータの区分説明。同意（なければ購入）の時点で効いていた条件を返す。 */
export function purchasedLicenseDesc(
  l: DataLicense,
  purchase: { termsAgreedAt?: string; completedAt?: string; createdAt?: string },
  locale?: string,
): string {
  const at = purchase.termsAgreedAt || purchase.completedAt || purchase.createdAt || "";
  const before = DATA_LICENSE_DESC_BEFORE_PROJECT_LIMIT[l];
  if (at && before && new Date(at).getTime() < new Date(LICENSE_PROJECT_LIMIT_FROM).getTime()) {
    return locale === "en" ? before.en : before.ja;
  }
  return dataLicenseDesc(l, locale);
}

export function dataLicenseLabel(l: DataLicense, locale?: string): string {
  return locale === "en" ? DATA_LICENSE_LABEL_EN[l] : DATA_LICENSE_LABEL[l];
}
export function dataLicenseDesc(l: DataLicense, locale?: string): string {
  return locale === "en" ? DATA_LICENSE_DESC_EN[l] : DATA_LICENSE_DESC[l];
}

export const ANNOTATION_KINDS = [
  "event",
  "parking",
  "loading",
  "measurement",
] as const;

/**
 * Draft-permissive URL: 空 / 絶対 http(s) URL / 同一オリジンの相対パス（/uploads/...）を許可。
 * アップロード由来の相対パスを `.url()` が弾いて下書き保存が無言で失敗していたのを解消。
 */
const urlOrPath = (message = "URL またはパスで入力してください") =>
  z
    .string()
    .max(2000)
    .refine((s) => s === "" || /^https?:\/\//.test(s) || s.startsWith("/"), {
      message,
    })
    .default("");

// Draft-permissive image: src can be empty (placeholder), alt optional.
export const propertyImageSchema = z.object({
  src: z
    .string()
    .max(2000)
    .refine((s) => s === "" || /^https?:\/\//.test(s) || s.startsWith("/"), {
      message: "URL 形式で入力してください",
    })
    .default(""),
  alt: z.string().max(200).default(""),
  /** EN版の代替テキスト（空なら alt をそのまま使う）。自動翻訳で埋まる。 */
  altEn: z.string().max(400).default(""),
  width: z.number().int().positive().default(1600),
  height: z.number().int().positive().default(1000),
  // トリミングの基準位置（object-position）。多様なアスペクト比の写真を
  // object-cover で切る際にどこを残すか。例: "center" / "top" / "left bottom"。
  focus: z.string().max(24).default("center"),
});

export const annotationSchema = z.object({
  id: z.string(),
  kind: z.enum(ANNOTATION_KINDS),
  label: z.string().min(1).max(40),
  note: z.string().max(500).optional().default(""),
  // 3D coordinates — placement UI is Phase 2. For now stored as optional.
  position: z
    .object({ x: z.number(), y: z.number(), z: z.number() })
    .optional(),
});

// ── Studio page builder blocks ───────────────────────────────
// The public studio page (/properties/[id]) can be composed from an ordered
// list of blocks. Some blocks (gallery/splat/specs) pull from the property
// record itself; others (heading/text/image/cta) carry their own content.
export const PAGE_BLOCK_KINDS = [
  "heading",
  "text",
  "image",
  "gallery",
  "splat",
  "specs",
  "cta",
  "divider",
] as const;
export type PageBlockKind = (typeof PAGE_BLOCK_KINDS)[number];

const blockBase = { id: z.string().min(1) };

export const pageBlockSchema = z.discriminatedUnion("kind", [
  z.object({
    ...blockBase,
    kind: z.literal("heading"),
    eyebrow: z.string().max(40).default(""),
    text: z.string().max(120).default(""),
  }),
  z.object({
    ...blockBase,
    kind: z.literal("text"),
    body: z.string().max(6000).default(""),
  }),
  z.object({
    ...blockBase,
    kind: z.literal("image"),
    src: z.string().max(2000).default(""),
    alt: z.string().max(200).default(""),
    caption: z.string().max(200).default(""),
  }),
  z.object({ ...blockBase, kind: z.literal("gallery") }),
  z.object({
    ...blockBase,
    kind: z.literal("splat"),
    caption: z.string().max(200).default(""),
  }),
  z.object({ ...blockBase, kind: z.literal("specs") }),
  z.object({
    ...blockBase,
    kind: z.literal("cta"),
    label: z.string().max(40).default("見積もり依頼"),
    href: z.string().max(300).default("/pricing"),
    note: z.string().max(200).default(""),
  }),
  z.object({ ...blockBase, kind: z.literal("divider") }),
]);
export type PageBlock = z.infer<typeof pageBlockSchema>;

export const PAGE_BLOCK_LABEL: Record<PageBlockKind, string> = {
  heading: "見出し",
  text: "本文",
  image: "画像",
  gallery: "写真ギャラリー",
  splat: "3DGS ビューアー",
  specs: "スペック表",
  cta: "CTA ボタン",
  divider: "区切り線",
};

export const propertySchema = z.object({
  id: z.string().min(1),
  ownerId: z.string().default(""),
  /** 公開URL(=id)を確認・変更した日時(ISO)。空なら未確認。
      renamePropertyAction（変更）と confirmPropertySlugAction（このURLでよい）
      の両方でセットされる。公開申請の必須項目（publishablePropertySchema）。 */
  urlConfirmedAt: z.string().default(""),
  status: z.enum(PROPERTY_STATUSES).default("draft"),
  visibility: z.enum(PROPERTY_VISIBILITIES).default("public"),

  // 1. Basic (draft-permissive — strictness applied in publishablePropertySchema)
  title: z.string().max(120).default(""),
  /** EN版の表示名（空なら title をそのまま使う）。summary/description も同様。 */
  titleEn: z.string().max(160).default(""),
  category: z.enum(PROPERTY_CATEGORIES),
  area: z.string().max(40).default(""),
  prefecture: z.string().max(20).default(""),
  city: z.string().max(40).default(""),
  /** EN版の市区町村表記（例: "Tsurumi, Yokohama"。空なら日本語のまま）。 */
  cityEn: z.string().max(80).default(""),
  hourlyPrice: z
    .number({ message: "数値で入力してください" })
    .int()
    .min(0, "0 以上で入力してください")
    .max(9999999)
    .default(0),
  /** Daily rate in JPY. 0 means "not offered as a daily plan" — only hourly. */
  dailyPrice: z
    .number({ message: "数値で入力してください" })
    .int()
    .min(0)
    .max(99999999)
    .default(0),
  /**
   * 料金の性質。道路使用許可が必要な屋外スポット等（permitRequired）向け:
   *   hourly = 通常の時間単価（既定値。hourlyPrice を ¥X/HR として表示）
   *   flat   = 時間に関わらず定額（hourlyPrice の値を「撮影許可」費用として表示）
   *   free   = 使用料無料（金額を表示せず「無料」と表示）
   */
  priceType: z.enum(["hourly", "flat", "free"]).default("hourly"),
  /**
   * 許可の種類（例: 道路使用許可 / 公園使用許可 / 施設利用許可）。
   * permitRequired な物件の表示文言に使う。空なら汎用の「撮影許可」。
   */
  permitType: z.string().max(40).default(""),
  /** EN版の許可種類表記（空なら日本語のまま）。自動翻訳で埋まる。 */
  permitTypeEn: z.string().max(80).default(""),
  summary: z.string().max(200, "200 文字以内で入力してください").default(""),
  summaryEn: z.string().max(400).default(""),

  // 1.5 — Studio kind (subdivides `category`, free-text with suggestions)
  studioType: z.string().max(40).default(""),

  // 1.6 — Geographic coordinates (for map placement and distance calc)
  coords: z
    .object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
    })
    .nullable()
    .default(null),

  // 2. Specs
  capacity: z.number().int().min(0).max(9999).default(0),
  /** 収容を人数で言えない物件の表記（例: 利用施設による）。capacity が 0 のときだけ出す（2026-09-30 品川学藝の依頼）。 */
  capacityNote: z.string().max(40).default(""),
  floorAreaSqm: z.number().min(0).max(99999).default(0),
  ceilingHeightM: z.number().min(0).max(50).default(0),
  powerVoltage: z.string().max(80).default(""),
  hasNaturalLight: z.boolean().default(false),
  parking: z.boolean().default(false),
  /** 駐車可能台数（0 = 未設定 / 台数不明）。 */
  parkingCapacity: z.number().int().min(0).max(9999).default(0),
  loadingDock: z.boolean().default(false),
  /** 防音設備の有無。 */
  soundproofing: z.boolean().default(false),
  /** インターネット回線の有無。 */
  hasInternet: z.boolean().default(false),
  /** 住所（都道府県・市区町村より詳細な番地まで）。 */
  address: z.string().max(120).default(""),
  /** EN版の住所表記（空なら日本語のまま）。自動翻訳で埋まる。 */
  addressEn: z.string().max(240).default(""),
  /** 最寄り駅（路線・駅名・徒歩分など自由記述）。 */
  nearestStation: z.string().max(80).default(""),
  /** EN版の最寄り駅表記（空なら日本語のまま）。自動翻訳で埋まる。 */
  nearestStationEn: z.string().max(160).default(""),

  // ── 利用条件・アクセス ──
  /** 利用可能時間（例: 24時間可（要相談））。自由記述の補足情報。 */
  availableHours: z.string().max(120).default(""),
  /** EN版の利用可能時間（空なら日本語のまま）。自動翻訳で埋まる。 */
  availableHoursEn: z.string().max(240).default(""),
  /** 利用可能な時間帯（開始〜終了）。"HH:mm" 24時間表記、どちらか片方でも空なら未設定扱い。 */
  customHoursStart: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .or(z.literal(""))
    .default(""),
  customHoursEnd: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .or(z.literal(""))
    .default(""),
  /** 撮影可能日（例: 平日／土日祝（要相談））。 */
  availableDays: z.string().max(120).default(""),
  /** 申込期限・リードタイム（例: 1週間前）。 */
  bookingDeadline: z.string().max(80).default(""),

  // ── 撮影条件（設備の有無） ──
  fireAllowed: z.boolean().default(false),
  greenRoom: z.boolean().default(false),
  restroom: z.boolean().default(false),
  airConditioning: z.boolean().default(false),
  smokingArea: z.boolean().default(false),
  /** エレベーター（2026-09-20 追加。機材搬入の可否を左右する）。寸法・積載は amenityNotes.elevator に。 */
  elevator: z.boolean().default(false),
  /**
   * 設備アイコンごとの1行メモ（2026-09-19 本人要望: 「何台駐車可能」「ネット速度」など）。
   * 物件ページの設備タイルの下に小さく出す。空なら何も出さない。駐車場は空のとき parkingCapacity を代用。
   */
  amenityNotes: z.object({
    parking: z.string().max(40).default(""),
    loadingDock: z.string().max(40).default(""),
    soundproofing: z.string().max(40).default(""),
    hasInternet: z.string().max(40).default(""),
    airConditioning: z.string().max(40).default(""),
    greenRoom: z.string().max(40).default(""),
    restroom: z.string().max(40).default(""),
    smokingArea: z.string().max(40).default(""),
    fireAllowed: z.string().max(40).default(""),
    elevator: z.string().max(40).default(""),
  }).default({ elevator: "", parking: "", loadingDock: "", soundproofing: "", hasInternet: "", airConditioning: "", greenRoom: "", restroom: "", smokingArea: "", fireAllowed: "" }),
  /** 設備メモの英語（2026-09-21 追加。EN ページでも1行メモが出るように）。空なら日本語のまま出す。 */
  amenityNotesEn: z.object({
    parking: z.string().max(80).default(""),
    loadingDock: z.string().max(80).default(""),
    soundproofing: z.string().max(80).default(""),
    hasInternet: z.string().max(80).default(""),
    airConditioning: z.string().max(80).default(""),
    greenRoom: z.string().max(80).default(""),
    restroom: z.string().max(80).default(""),
    smokingArea: z.string().max(80).default(""),
    fireAllowed: z.string().max(80).default(""),
    elevator: z.string().max(80).default(""),
  }).default({ elevator: "", parking: "", loadingDock: "", soundproofing: "", hasInternet: "", airConditioning: "", greenRoom: "", restroom: "", smokingArea: "", fireAllowed: "" }),

  // ── 料金の内訳 ──
  /** 最低利用時間（h）。0 = 設定なし。 */
  minUsageHours: z.number().int().min(0).max(999).default(0),
  /**
   * 用途別の時間料金（例: スチール 16,500 / ムービー 18,700）。空なら hourlyPrice だけを使う。
   * 物件ページの料金シミュレーションで用途を切り替える（2026-09-20）。
   */
  ratePlans: z.array(z.object({
    label: z.string().max(40).default(""),
    labelEn: z.string().max(80).default(""),
    hourlyPrice: z.number().int().min(0).max(9999999).default(0),
    minHours: z.number().int().min(0).max(999).default(0),
  })).max(6).default([]),
  /**
   * 割増（例: 夜間 20:00〜8:00 +20% / 土日祝 +20%）。holidays=true は曜日の割増で時間帯は見ない。
   * 同じ1時間に複数当てはまる場合は高い率を1つだけ掛ける（simulatePrice）。
   */
  rateSurcharges: z.array(z.object({
    label: z.string().max(40).default(""),
    labelEn: z.string().max(80).default(""),
    percent: z.number().int().min(-100).max(300).default(0),
    fromHour: z.number().int().min(0).max(24).default(0),
    toHour: z.number().int().min(0).max(24).default(0),
    holidays: z.boolean().default(false),
    /** holidays=true のとき土曜も対象にするか（「日曜・祝日のみ割増」のスタジオは false）。 */
    includeSaturday: z.boolean().default(true),
    /**
     * N 時間以上の利用でこの割増を免除する（2026-09-21 STUDIO MONTFORT の土日祝ルール）。
     * 0 = 免除なし。例: 土日祝 +50% / waiveFromHours=4 → 4時間以上の予約は通常料金。
     * 既存データには無いフィールドなので default(0) で従来どおり解釈される。
     */
    waiveFromHours: z.number().int().min(0).max(24).default(0),
  })).max(4).default([]),
  /**
   * スタジオが決めた料金の目安（2026-10-01 ビュースタジオ水道橋の依頼）。空なら単価×時間で自動の目安（少人数／半日／1日）。
   * 管理料・時間で変わる単価などで自動計算と合わないスタジオは、公式の金額をそのまま行にする。
   */
  priceEstimates: z.array(z.object({
    label: z.string().min(1).max(20),
    labelEn: z.string().max(40).default(""),
    hours: z.number().int().min(1).max(24),
    total: z.number().int().min(0).max(99999999),
  })).max(6).default([]),
  /** 料金シミュレーションを出さない（目安の表だけにする）。自動計算が実際の料金と合わないスタジオ向け。 */
  hidePriceSimulator: z.boolean().default(false),
  /**
   * 1日（24時間まで）の料金の上限（円。0 = 上限なし）。2026-10-03 スタジオカサブランカ
   * 「夜間・日曜祝日の割増があっても1日の上限は150,000円」。目安とシミュレーションの合計をこの額で止める。
   */
  dailyCapPrice: z.number().int().min(0).max(99999999).default(0),
  /** 表示金額が税込なら true（false = 税別）。 */
  taxIncluded: z.boolean().default(false),
  /** 時間単価が「〜」（人数・内容で上がる最低額）なら true。表示に「〜」を付ける（2026-10-08 ダイスロケーション「¥25,000〜/h」）。 */
  priceFrom: z.boolean().default(false),
  /** ロケハン費（例: 1.5hまで無料）。 */
  scoutingFee: z.string().max(120).default(""),
  /** 追加費用（照明・音響・機材など。複数行可）。 */
  extraFees: z.string().max(500).default(""),

  // ── ルール・規程 ──
  /** 禁止事項（複数行可）。 */
  prohibitedItems: z.string().max(1000).default(""),
  /** キャンセルポリシー（複数行可）。 */
  cancellationPolicy: z.string().max(1000).default(""),
  /** 保険加入の要否。 */
  insuranceRequired: z.boolean().default(false),
  /** 立ち会いの要否。 */
  attendanceRequired: z.boolean().default(false),

  // ── 実績・特徴 ──
  /** 撮影実績（例: MV／映画／ドラマ／CM）。 */
  shootingHistory: z.string().max(300).default(""),
  /** 撮影できるシーン・空間（例: 教室、屋上、図書館、ホール。複数行可）。 */
  availableScenes: z.string().max(500).default(""),
  /** 内装・床/壁の素材・色。 */
  interiorNotes: z.string().max(300).default(""),
  /** 自然光の方角・入り方（例: 南向き大窓、午前順光）。 */
  lightDirection: z.string().max(80).default(""),
  /** 周辺環境（例: 静かな住宅街／湾岸の再開発エリア）。 */
  surroundings: z.string().max(300).default(""),

  // ⚠ 上限は検索キーワードとして使い切れる余地を残すため 60 に設定
  //   （旧20は AIタグ自動生成が1回で12個返すだけで手入力の余地がほぼ無かった）。
  tags: z.array(z.string().min(1).max(20)).max(60).default([]),
  /**
   * 英語欄が個別に無い自由記述の英訳（2026-09-29）。キー＝欄の名前（TEXT_EN_FIELDS）か「tag:<日本語タグ>」。
   * 訳した時点の日本語（ja）も持ち、日本語が書き換わったら古い英訳を使わない（未翻訳に戻る）。
   * 以前は料金の補足・キャンセル規定・電源などに英語欄が無く、英語ページに日本語がそのまま出ていた。
   */
  textEn: z
    .record(z.string().max(60), z.object({ ja: z.string().max(1000), en: z.string().max(2000) }))
    .default({}),

  // 2.5 Contact — property-level contact info (overrides account-level)
  contactWebsite: z.string().max(300).default(""),
  contactPhone: z.string().max(40).default(""),
  contactEmail: z.string().max(120).default(""),

  // 2.55 Permit-required public spot (例: スクランブル交差点など、施設所有者への
  // 通常の問い合わせ先が存在せず、撮影に道路使用許可等の別手続きが必要な場所)
  permitRequired: z.boolean().default(false),
  permitNotes: z.string().max(1000).default(""),
  /** EN版の許可・注意事項（空なら日本語のまま）。自動翻訳で埋まる。警察署名・
   *  電話番号等の実務情報は原文のまま保持される想定。 */
  permitNotesEn: z.string().max(2000).default(""),

  // 2.6 Blueprints / floor plans
  blueprints: z.array(z.object({
    label: z.string().max(60).default(""),
    /** 図面ラベルの英語（2026-09-21 追加。EN ページのタブ表示に使う）。 */
    labelEn: z.string().max(120).default(""),
    url: urlOrPath(),
    /** 図面の中の日本語とその英訳（2026-10-16。定期処理 media-english-job が画像から作る。EN ページで図面の下に出す）。 */
    textEn: z.array(z.object({ ja: z.string().max(200), en: z.string().max(400) })).max(120).default([]),
    /** textEn を作ったときの url。図面を差し替えたら作り直す。 */
    textEnFor: z.string().max(2000).default(""),
    /** 図面の英語版の画像（日本語を英語に描き直したもの。2026-10-16。plans_en.py が作る）。EN ページでこちらを出す。 */
    urlEn: urlOrPath(),
    /** urlEn を作ったときの url。図面を差し替えたら古い英語版は使わない。 */
    urlEnFor: z.string().max(2000).default(""),
  })).max(10).default([]),

  /**
   * 位置から見る写真（2026-11-26 本人「2D表示、3Dビューアーと併用するのやめよう。代わりに物件ページに建物ごとに
   * 平面図に点を打った画像をのせよう」。参考は図面の矢印を押すとその位置からの写真が出るスタジオ紹介ページ）。
   * 1 件 = 1 つの場所（シーン・階）。図は 3DGS を真上から見た図、点はツアーの地点（scripts/photomap-build.mjs が作る）。
   * - x, y は図の左上からの割合（0〜1）。yaw は図の上を 0 とした時計回りの角度（度）で、写真の正面の向き。
   * - 写真は `${photoBase}${点の id}-{f,r,b,l}.jpg`（6 方向の画像のうち横の 4 枚。.s.jpg は軽い版）。f が yaw の向き、r が右 90°。
   */
  photoMaps: z.array(z.object({
    label: z.string().max(60).default(""),
    labelEn: z.string().max(120).default(""),
    image: z.object({ src: z.string().max(2000), width: z.number().int().positive(), height: z.number().int().positive() }),
    photoBase: z.string().max(400), metersWide: z.number().positive().max(2000).optional(), plan: z.object({ outer: z.array(z.array(z.number()).length(4)).max(1500).default([]), dashed: z.array(z.array(z.number()).length(4)).max(1500).default([]), walls: z.array(z.array(z.number()).length(4)).max(800).default([]), cols: z.array(z.array(z.number()).length(4)).max(400).default([]), furn: z.array(z.array(z.number()).max(64)).max(300).default([]), flines: z.array(z.array(z.number()).length(4)).max(800).default([]), labels: z.array(z.tuple([z.number(), z.number(), z.string().max(40), z.string().max(60)]).rest(z.number())).max(60).default([]) }).optional(),
    points: z.array(z.object({
      id: z.string().max(20),
      x: z.number().min(0).max(1),
      y: z.number().min(0).max(1),
      yaw: z.number(),
      /** 別のシーンの地点を同じ図面に載せるとき、その地点の写真の photoBase（2026-11-26。公式図面 1 枚に 2 シーン）。 */
      base: z.string().max(400).optional(),
      /** 最初に見せる向き: 正面(f)から時計回りの度（photomap-bestview.py が見通しと画の情報量で選ぶ）。矢印もこの向き。 */
      // 0〜360 で書かれた値（photomap-bestview.py）も -180〜180 に正規化して受ける。範囲外で落とすと
      // 一覧の救済で photoMaps ごと既定値（空）になり、「位置から見る」が消えていた（2026-12-17 本番ログで26物件）。
      o: z.preprocess((v) => (typeof v === "number" && Number.isFinite(v) ? ((((v + 180) % 360) + 360) % 360) - 180 : v), z.number().min(-180).max(180)).optional(),
      /** 自動配置ルール v1（2026-11-30）: room = 部屋の代表点（青）、add = 床を新しく見せる追加点（橙） */
      kind: z.enum(["room", "add"]).optional(),
      /** 図の扇形（画角 80°・実寸 2.5m・壁で切る）。図の幅・高さに対する 0〜1 の x,y を交互に並べた多角形 */
      fan: z.array(z.number()).max(120).optional(),
      /** 「ここから3Dで見る」で開く視点（ビューアーの座標・yaw はラジアン） */
      pose: z.object({ x: z.number(), y: z.number(), z: z.number(), yaw: z.number() }).optional(),
    })).max(300).default([]),
    /** この図の点が属するシーン（splatUrl に含まれる文字列。「ここから3Dで見る」がどの 3D を開くか） */
    scene: z.string().max(200).optional(),
  })).max(12).default([]),

  // 3. Description
  description: z.string().max(4000).default(""),
  descriptionEn: z.string().max(8000).default(""),

  // 4. Photos
  cover: propertyImageSchema,
  gallery: z.array(propertyImageSchema).max(40).default([]),

  // 5. 3DGS
  splatUrl: urlOrPath(),
  zipUrl: urlOrPath(),
  zipSizeMb: z.number().min(0).max(99999).default(0),
  splatSizeMb: z.number().min(0).max(99999).default(0),
  splatItems: z.array(z.object({
    // シーンの永続識別子。配列内の位置(index)は並び替え/削除で動くため、
    // トークン解除(view-unlocks)の紐付けキーには index ではなくこの id を使う。
    // 空文字なら store.ts の読み込み時に一度だけ自動採番して書き戻す。
    id: z.string().default(""),
    label: z.string().max(60).default(""),
    /** EN版のシーン名（空なら label をそのまま使う）。自動翻訳で埋まる。 */
    labelEn: z.string().max(120).default(""),
    splatUrl: urlOrPath(),
    // Immutable prior previews retained for recovery and asset-cleanup protection.
    editVersions: z.array(z.object({
      url: urlOrPath(), sizeMb: z.number().min(0), savedAt: z.string().datetime(),
      key: z.string().regex(/^[a-f0-9]{64}$/),
    })).optional(),
    /**
     * 参照保存（2026-09-21）: オンライン編集の保存は 3DGS 本体を埋め込まず、元の RAD を段階読み込みで参照する。
     * その元ファイル。splatUrl が編集後の小さいアーカイブ（.zip）のときだけ使われる。サーバーが attach 時に記録する。
     */
    streamUrl: urlOrPath().optional(),
    /** 元ファイルの大きさ（表示用。sizeMb は編集後アーカイブの大きさになるため）。 */
    streamSizeMb: z.number().min(0).max(99999).optional(),
    previewVideoUrl: urlOrPath(),
    sizeMb: z.number().min(0).max(99999).default(0),
    notes: z.string().max(500).default(""),
    forSale: z.boolean().default(false),
    salePrice: z.number().int().min(0).max(99999999).default(0),
    /**
     * このデータ単体の限定無料期間（¥0で購入可能にする）。旧実装は
     * 全物件共通のサイト設定(dataSaleFreePeriod)だったが、同じ物件内でも
     * データごとにキャンペーン時期が異なるケースに対応するためアイテム
     * 単位に変更（2026-07-23）。判定ロジックは settings-schema.ts の
     * dataSalePeriodStatus/isDataSaleFree/isDataSaleDisabled をそのまま再利用。
     */
    freePeriod: dataSaleFreePeriodSchema.default({
      enabled: false,
      startAt: null,
      endAt: null,
      note: "",
      afterEnd: "revert_to_price",
    }),
    saleDescription: z.string().max(1000).default(""),
    /** EN版の販売説明文（空なら日本語のまま）。 */
    saleDescriptionEn: z.string().max(2000).default(""),
    /**
     * ビューアー注釈（シーンの project.json の写真ピン・区画ラベル）の英訳（2026-10-16）。
     * 定期処理 media-english-job が作り、/api/scene-text-en から ?lang=en のビューアーへ渡す。
     * source はこれを作ったときの splatUrl（シーンを保存し直したら作り直す）。
     */
    sceneTextEn: z.object({
      source: z.string().max(2000).default(""),
      texts: z.record(z.string(), z.string().max(2000)).default({}),
      images: z.record(z.string(), z.array(z.object({ ja: z.string().max(200), en: z.string().max(400) })).max(120)).default({}),
      /** 画像（写真ピン）の英訳を後回しにした印（Claude の鍵が効かなかった回）。 */
      imagesPending: z.boolean().optional(),
      /** 写真ピンの英語版の画像（画像の鍵 → URL）。plans_en.py --scenes が作る。EN のビューアーはこちらを出す。 */
      imagesEn: z.record(z.string(), z.string().max(2000)).optional(),
    }).optional(),
    accessLevel: z.enum(SPLAT_ACCESS_LEVELS).default("public"),
    // 販売用ダウンロードファイル（PLY & OBJ の ZIP）— ビューアー用 splatUrl とは別
    downloadFileUrl: urlOrPath(),
    downloadFileSizeMb: z.number().min(0).max(99999).default(0),
    downloadFileFormat: z.string().max(40).default("PLY & OBJ (ZIP)"),
    // TurboSquid風マルチ形式DL: 1購入で複数形式を個別ダウンロード可能にする。
    // 空なら上の downloadFileUrl を単一形式としてフォールバック扱い。
    downloadFiles: z.array(z.object({
      format: z.string().max(40).default(""),
      url: urlOrPath(),
      sizeMb: z.number().min(0).max(99999).default(0),
    })).max(10).default([]),
    // 商品スペック（TurboSquid風）。データ容量(sizeMb)は既存フィールドを使い回す
    // （旧 pointCount＝点群数は「あっても参考にならない」との判断で撤去済み）。
    captureDevice: z.string().max(80).default(""),
    // 販売ライセンス区分（レガシー単一ティア）。licenseOptions が空の場合の
    // フォールバックとして残す（既存データとの後方互換）。
    license: z.enum(DATA_LICENSES).default("standard"),
    // 複数ライセンス区分をそれぞれ価格を付けて販売できるようにする
    // (downloadFiles と同じ「マルチ + レガシー単一フォールバック」パターン)。
    // 空なら上の license/salePrice を単一ティアとしてフォールバック扱い
    // (resolveLicenseOptions() を参照)。買い手は購入時にこの中から1つ選ぶ。
    licenseOptions: z.array(z.object({
      license: z.enum(DATA_LICENSES),
      price: z.number().int().min(0).max(199999998),
    }).refine((option) => option.license === "extended" || option.price <= 99999999, {
      message: "価格は99,999,999円以下で入力してください",
      path: ["price"],
    })).max(4).default([]),
    // エディトリアル(報道・教育限定)ライセンスで販売する場合に必須の権利者
    // クレジット表記。公開ページ・購入時のライセンステキストに表示する。
    editorialRightsCredit: z.string().max(300).default(""),
    // 施設との契約（別紙）で決めた、購入者に守らせる利用条件。既定は制限なし
    // （自社撮影など施設の制限がない物件）。購入画面に表示し、データ購入規約で
    // 購入者に遵守させる。2026-09-19 追加。
    usageRestrictions: z.object({
      noAlteration: z.boolean().default(false),
      noDestruction: z.boolean().default(false),
      noDarkThemes: z.boolean().default(false),
      credit: z.enum(["none", "required", "hide_name"]).default("none"),
      creditText: z.string().max(200).default(""),
    }).default({ noAlteration: false, noDestruction: false, noDarkThemes: false, credit: "none", creditText: "" }),
    // 日付別バージョン管理: 再スキャン等で更新された一括ダウンロードZIPを
    // 日付ごとに保持する(downloadFiles と同じ「マルチ + 単一フォールバック」
    // パターン)。空なら上の downloadFileUrl/scannedAt を単一バージョン扱い
    // (resolveDownloadVersions() を参照)。価格差は無いため購入時の選択は
    // 不要 — 購入後、購入履歴ページでいつでもどの日付でもダウンロード可能。
    downloadVersions: z.array(z.object({
      date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD で入力してください")
        .or(z.literal("")),
      url: urlOrPath(),
      sizeMb: z.number().min(0).max(99999).default(0),
    })).max(20).default([]),
  })).max(20).default([]),
  splatNotes: z.string().max(2000).default(""),
  scannedAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD で入力してください")
    .or(z.literal(""))
    .default(""),
  splatDataUpdatedAt: z.string().datetime().or(z.literal("")).default(""),
  /**
   * Token cost for one 3DGS walkthrough viewing. See TOKEN_COST_VALUES.
   *    1 = ハウススタジオ / 小規模 (≤ 150㎡ 目安)
   *    2 = 中規模スタジオ (150-400㎡ 目安)
   *    3 = 広大なシーン (屋外・大敷地・400㎡ 超 or 複雑な空間)
   *   10 = Zepp級 / アリーナ
   *   20 = 大型ドーム・複合施設 (複数区画/複数シーン規模)
   *
   * 会場クラスは 2026-09-17 に 3/5 から 10/20 へ引き上げた。individual(16) では
   * 大型ドームを 1 度も視聴できず、studio(32) で月 1 件、team(120) で月 6 件。
   * 会場を見たい閲覧者を上位プランへ寄せるのが狙い。付与数は据え置き。
   *
   * Subscription plans grant a monthly token budget; Free gives 1 walk-through
   * irrespective of cost.
   */
  tokenCost: z
    .preprocess(
      // 旧スケールの 5（大型ドーム）は 20 へ読み替える。保存済みレコードを
      // 移行しなくても list() で null 落ちしないための後方互換。
      // ⚠ 旧 3 は「ドーム/大規模」で新 3「広大なシーン」とは意味が違うが、
      // 値としては有効なので自動変換できない。既存の 3 は個別に見直すこと。
      (v) => (v === 5 ? 20 : v),
      z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(10), z.literal(20)]),
    )
    .default(1),
  /**
   * 空間の複雑さ（DECISION_LOG D-008 の検証用・非公開の分析タグ）。
   *
   * 判定軸は「**3Dが、その物件が既に持っている写真＋図面に勝つか**」。
   * サイズ基準の tokenCost とは独立した軸である点に注意:
   *   complex … 多部屋ハウススタジオ・特殊内装・複雑構造（小さくても complex）
   *   simple  … 白ホリ等の単室（広くても simple。写真1枚と平面図でほぼ伝わる）
   *
   * どの空間タイプが実際に閲覧・成約されたかを後から集計し、「スキャンすべき
   * 対象」を実測で決めるために記録する。今この欄を持たせておかないと、
   * 後から遡って分類できない（＝判断が永久に推測のままになる）。
   * unset = 未分類（既存データの初期値。明示的な simple とは区別する）
   */
  spatialComplexity: z.enum(["unset", "simple", "complex"]).default("unset"),
  /**
   * スタジオが公開申請した日時 (ISO)。null = 未申請。
   * 公開時・却下時にクリアする。運営一覧の「申請中」バッジの根拠。
   *
   * 新しい status は増やさない: status は draft のまま、この欄の有無だけで
   * 「申請中」を表現する（既存の status 遷移・一括操作・フィルタを壊さないため）。
   */
  publishRequestedAt: z.string().nullable().default(null),
  /**
   * 公開ワークフロー（下書き→公開申請→公開）の監査記録（2026-09-20）。
   * サーバ管理フィールド: エディタ保存では書き換えず、専用アクションだけが更新する。
   * 全欄 null 既定なので、旧レコードや Dropbox パイプラインが SQL で書く行
   * （この欄を持たない）もそのまま parse できる。
   * 遷移ロジックは lib/publish-flow.ts。設計: docs/property-publish-workflow-2026-09-20.md
   */
  publishFlow: z
    .object({
      /** 公開申請に入れた日時と操作者（運営のメール or 名前）。 */
      requestedAt: z.string().nullable().default(null),
      requestedBy: z.string().nullable().default(null),
      /** スタジオへ確認メールを送った日時・宛先・送信モード。 */
      studioNotifiedAt: z.string().nullable().default(null),
      studioNotifiedTo: z.string().nullable().default(null),
      /** sent=実送信 / dry-run=開発環境などで送信せずログのみ / skipped=送らずに申請中にした */
      studioNotifyMode: z.enum(["sent", "dry-run", "skipped"]).nullable().default(null),
      /** スタジオから「この内容でOK」の返事をもらった日時（運営が手動で記録）。 */
      studioConfirmedAt: z.string().nullable().default(null),
      /**
       * 確認の取り方。admin=運営が手動で記録 / studio-link=スタジオがプレビューの承認ボタンを押した（2026-09-21）/
       * deemed=未回答のためみなし承認（掲載規約 第4条3項。2026-10-08）。
       */
      studioConfirmedVia: z.enum(["admin", "studio-link", "deemed"]).nullable().default(null),
      /**
       * みなし承認の流れ（掲載規約 第4条3項・2026-10-08）。確認メールから14日で再確認メールを1通、
       * 再確認から7日で回答が無ければ公開する（定期実行 deemed-approval-job.ts）。
       * 再確認メールを送った日時と送信モード（sent=実送信 / dry-run=送っていない）。
       */
      studioReconfirmSentAt: z.string().nullable().default(null),
      studioReconfirmMode: z.enum(["sent", "dry-run"]).nullable().default(null),
      /** スタジオから修正の依頼を受けた日時（運営が記録）。記録がある間はみなし承認しない。 */
      studioChangesRequestedAt: z.string().nullable().default(null),
      /** みなし承認で公開した日時と主体（"system:deemed-approval"）。運営が後から分かるように残す。 */
      deemedApprovedAt: z.string().nullable().default(null),
      deemedApprovedBy: z.string().nullable().default(null),
      /** みなし承認の期限は来たが、公開に必要な項目が足りず保留した日時（運営への通知は1回だけ）。 */
      deemedApprovalHeldAt: z.string().nullable().default(null),
      /** 承認ボタン用キーの SHA-256。キー本体は確認メールのURLにだけ入る（保存しない）。メールを送り直すと入れ替わる。 */
      studioApproveKeyHash: z.string().nullable().default(null),
      /** このワークフローを経て公開した日時（直近の公開）。 */
      publishedAt: z.string().nullable().default(null),
      /** スタジオが確認ページで掲載写真を直接編集した最後の日時（2026-10-02）。運営が気づけるように。 */
      studioPhotosEditedAt: z.string().nullable().default(null),
    })
    .prefault({}),
  annotations: z.array(annotationSchema).max(200).default([]),

  /**
   * 3Dデータ販売の許諾（2026-09-26 本人指示「3D販売許諾を確認メール送信時に送りたい」）。
   *
   * 掲載の確認メールに販売許諾のお願いと規約を同送し、スタジオはプレビュー画面の
   * ボタンで「販売してよい／しない」を答える。答えは掲載の承認とは別に記録する
   * （掲載はOKだがデータ販売はNG、という返事があり得るため）。
   * 回答リンクのキーは publishFlow.studioApproveKeyHash と違って**公開後も消さない**
   * （公開後に販売の可否だけ返ってくることがある）。
   */
  dataSaleConsent: z
    .object({
      status: z.enum(["unasked", "asked", "granted", "declined"]).default("unasked"),
      askedAt: z.string().nullable().default(null),
      answeredAt: z.string().nullable().default(null),
      /** studio-link=スタジオがプレビューのボタンを押した / admin=運営がメールの返事を記録した。 */
      answeredVia: z.enum(["studio-link", "admin"]).nullable().default(null),
      /** スタジオの条件・希望価格などの自由記入（回答フォームで受ける）。 */
      note: z.string().max(400).default(""),
      /** 許諾をもらった時点で提示していた販売価格（税込・円）。値上げ時の説明の根拠。 */
      proposedPrice: z.number().int().min(0).max(99999999).default(0),
      /** 回答リンク用キーの SHA-256。キー本体は確認メールのURLにだけ入る。 */
      keyHash: z.string().nullable().default(null),
    })
    .prefault({}),

  // Data sale fields moved to splatItems[].forSale/salePrice/saleDescription

  // 6. Studio page builder — ordered content blocks for the public page.
  //    Empty = render the default detail layout (no regression).
  pageBlocks: z.array(pageBlockSchema).max(60).default([]),

  // Meta
  createdAt: z.string().datetime().optional(),
  updatedAt: z.string().datetime().optional(),
  /**
   * 初回公開時刻 (ISO)。publish 系アクションが「未設定のときだけ」刻む
   * サーバ管理フィールド（下書き⇄公開を往復しても最初の公開日を保持）。
   * カタログの "New" バッジ（公開から2週間）の基準。旧データは未設定
   * のため、判定側は createdAt にフォールバックする。
   */
  publishedAt: z.string().datetime().optional(),
});

/**
 * 並び順「新着」の基準になる時刻（初回公開。旧データは作成時刻）。
 *
 * updatedAt は使わない: 販売データの差し替えや英訳の補完など、中身を直すたびに書き換わるので、
 * 新しく載った物件ではなく「最後に触った物件」が先頭に来てしまう（2026-10-14 本人指摘
 * 「新しい順、これ更新順じゃない」。前日に販売データを足した8物件が先頭に並んでいた）。
 */
export function listedAt(p: { publishedAt?: string; createdAt?: string }): string {
  return p.publishedAt || p.createdAt || "";
}

/** 公開(初回)から2週間以内なら true — カタログ・物件ページの "New" バッジ判定（2026-11-10 本人指示で2ヶ月→2週間）。 */
export function isNewProperty(
  p: { publishedAt?: string; createdAt?: string },
  now: Date = new Date(),
): boolean {
  const base = listedAt(p);
  if (!base) return false;
  const d = new Date(base);
  if (Number.isNaN(d.getTime())) return false;
  return now.getTime() < d.getTime() + 14 * 24 * 60 * 60 * 1000;
}

/**
 * Schema used when publishing — re-validates with stricter rules.
 * All "required for publish" fields are enforced here, not in the draft schema.
 */
/** 公開に必要なギャラリー枚数（カバーを除く）。2026-09-19 会議で「最低6枚」。 */
export const MIN_PUBLISH_GALLERY = 6;

export const publishablePropertySchema = propertySchema.extend({
  urlConfirmedAt: z.string().min(1, "公開URLを確認してください"),
  title: z
    .string()
    .min(2, "タイトルは 2 文字以上で入力してください")
    .max(120),
  area: z.string().min(1, "エリアを入力してください").max(40),
  prefecture: z.string().min(1, "都道府県を入力してください").max(20),
  city: z.string().min(1, "市区町村を入力してください").max(40),
  summary: z
    .string()
    .min(10, "紹介文は 10 文字以上で入力してください")
    .max(200),
  cover: propertyImageSchema.extend({
    src: z
      .string()
      .min(1, "公開にはカバー画像が必須です")
      .refine((s) => /^https?:\/\//.test(s) || s.startsWith("/"), {
        message: "公開にはカバー画像が必須です",
      }),
    alt: z.string().min(1, "カバー画像の代替テキストを入力してください"),
  }),
}).superRefine((data, ctx) => {
  // 2026-09-19 UI改善会議: 公開前に必ず揃えるもの。
  // ① 問い合わせの送り先（メール or 公式サイト）。contactEmail が空だと
  //    問い合わせフォームが施設に転送されない（inquiry-actions.ts）。
  if (!data.permitRequired && !data.contactEmail.trim() && !data.contactWebsite.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["contactEmail"],
      message: "問い合わせ先のメールアドレス（なければ公式サイトの問い合わせページURL）を入力してください",
    });
  }
  // ② ギャラリーの枚数は公開の条件にしない（2026-10-09 本人指示「写真が足りなくても公開できるように」）。
  //    公式・フィルムコミッションに写真が少ない物件（ENDURE HOME 等）が、写真待ちで止まっていたため。
  //    6枚（MIN_PUBLISH_GALLERY）は目安として残し、確認メールの写真依頼・掲載前チェックで知らせる。

  // 3DGS データは公開の必須条件ではない（都のロケーションボックス等の写真のみ
  // カタログと同様、スキャン前でも掲載できるようにする）。3DGS が無い物件は
  // 詳細ページ側で「3DGSデータは準備中です」の空表示にフォールバックする
  // （property-detail-view.tsx）。

  // 料金も公開の条件にしない（2026-10-09 本人指示）。単価を公開していない施設
  // （「ご相談ください」）が多く、0円のままなら詳細ページ・カードは「お問い合わせください」
  // と出る（property-detail-view.tsx / property-card.tsx）。

  // forSale=true（3Dデータ販売中）なのにダウンロードファイルが1つも無い項目は
  // 公開させない。以前は管理画面の一覧で「⚠DLファイル未設定」を警告表示する
  // だけで公開自体は止めておらず、購入APIが購入自体を409で弾くことで実害を
  // 防いでいたが、管理者が矛盾した状態のまま公開できてしまっていた。
  data.splatItems.forEach((item, i) => {
    if (!item.forSale) return;
    const hasFile =
      item.downloadFiles.some((f) => f.url && f.format) || !!item.downloadFileUrl;
    if (!hasFile) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["splatItems", i, "downloadFileUrl"],
        message: `「${item.label || `シーン#${i + 1}`}」は販売中に設定されていますが、ダウンロードファイルが未設定です`,
      });
    }

    // エディトリアル(報道・教育限定)ライセンスで売る項目は、公開時に権利者
    // クレジット表記が必須（ニュース・報道等での利用時に表示義務があるため）。
    const usesEditorial =
      item.licenseOptions.length > 0
        ? item.licenseOptions.some((o) => o.license === "editorial")
        : item.license === "editorial";
    if (usesEditorial && !item.editorialRightsCredit.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["splatItems", i, "editorialRightsCredit"],
        message: `「${item.label || `シーン#${i + 1}`}」はエディトリアルライセンスで販売されていますが、権利表記が未入力です`,
      });
    }
  });
});

export type Property = z.infer<typeof propertySchema>;
export type PropertyImage = z.infer<typeof propertyImageSchema>;
export type Annotation = z.infer<typeof annotationSchema>;
export type PropertyCategory = (typeof PROPERTY_CATEGORIES)[number];
export type PropertyStatus = (typeof PROPERTY_STATUSES)[number];
export type PropertyVisibility = (typeof PROPERTY_VISIBILITIES)[number];
export type AnnotationKind = (typeof ANNOTATION_KINDS)[number];

export const CATEGORY_LABEL: Record<PropertyCategory, string> = {
  studio: "スタジオ",
  warehouse: "倉庫",
  house: "住宅",
  school: "学校",
  shop: "店舗",
  outdoor: "屋外",
  venue: "会場 / ドーム",
};

export const CATEGORY_LABEL_EN: Record<PropertyCategory, string> = {
  studio: "Studio",
  warehouse: "Warehouse",
  house: "House",
  school: "School",
  shop: "Shop",
  outdoor: "Outdoor",
  venue: "Venue / Dome",
};

/** locale-aware カテゴリ名。locale="en" で英語、それ以外は日本語。 */
export function categoryLabel(cat: PropertyCategory, locale?: string): string {
  return locale === "en" ? CATEGORY_LABEL_EN[cat] : CATEGORY_LABEL[cat];
}

/** 47都道府県のローマ字表記（EN版の所在地表示用）。 */
export const PREFECTURE_EN: Record<string, string> = {
  北海道: "Hokkaido", 青森県: "Aomori", 岩手県: "Iwate", 宮城県: "Miyagi",
  秋田県: "Akita", 山形県: "Yamagata", 福島県: "Fukushima", 茨城県: "Ibaraki",
  栃木県: "Tochigi", 群馬県: "Gunma", 埼玉県: "Saitama", 千葉県: "Chiba",
  東京都: "Tokyo", 神奈川県: "Kanagawa", 新潟県: "Niigata", 富山県: "Toyama",
  石川県: "Ishikawa", 福井県: "Fukui", 山梨県: "Yamanashi", 長野県: "Nagano",
  岐阜県: "Gifu", 静岡県: "Shizuoka", 愛知県: "Aichi", 三重県: "Mie",
  滋賀県: "Shiga", 京都府: "Kyoto", 大阪府: "Osaka", 兵庫県: "Hyogo",
  奈良県: "Nara", 和歌山県: "Wakayama", 鳥取県: "Tottori", 島根県: "Shimane",
  岡山県: "Okayama", 広島県: "Hiroshima", 山口県: "Yamaguchi", 徳島県: "Tokushima",
  香川県: "Kagawa", 愛媛県: "Ehime", 高知県: "Kochi", 福岡県: "Fukuoka",
  佐賀県: "Saga", 長崎県: "Nagasaki", 熊本県: "Kumamoto", 大分県: "Oita",
  宮崎県: "Miyazaki", 鹿児島県: "Kagoshima", 沖縄県: "Okinawa",
};

// 「神奈川エリア」のように suffix 抜きで書かれるエリア名 → romaji の逆引き。
const PREFECTURE_EN_BY_BASE: Record<string, string> = Object.fromEntries(
  Object.entries(PREFECTURE_EN).map(([jp, enName]) => [jp.replace(/[都道府県]$/, ""), enName]),
);

/** "神奈川エリア" → "Kanagawa Area"。未知のエリア名はそのまま返す。 */
export function areaLabelEn(area: string): string {
  const m = area.match(/^(.+?)エリア$/);
  if (m && PREFECTURE_EN_BY_BASE[m[1]]) return `${PREFECTURE_EN_BY_BASE[m[1]]} Area`;
  return area;
}

/** よく使うスタジオ種類の英訳（ベストエフォート。未知はそのまま表示）。 */
export const STUDIO_TYPE_EN: Record<string, string> = {
  倉庫: "Warehouse", 白ホリスタジオ: "Cyclorama studio", ハウススタジオ: "House studio",
  スタジオ: "Studio", 古民家: "Traditional house", 廃墟: "Ruins", 工場: "Factory",
  学校: "School", 店舗: "Shop", 屋外: "Outdoor", 会場: "Venue", ドーム: "Dome",
  体育館: "Gymnasium", オフィス: "Office", 教会: "Church", 住宅: "House",
  交差点: "Intersection", 路地: "Alley", 商店街: "Shopping street", 駅: "Station",
  橋: "Bridge", 神社: "Shrine", 寺: "Temple", 公園: "Park", 海岸: "Coast",
  // エディターの候補（STUDIO_TYPE_SUGGESTIONS）は全部ここで訳せるようにする（2026-09-29）。
  白ホリゾント: "White cyclorama", 黒ホリゾント: "Black cyclorama", ガレージ: "Garage", 一軒家: "Detached house",
  "マンション / レジデンス": "Apartment / Residence", 商業店舗: "Commercial shop", "カフェ / レストラン": "Cafe / Restaurant",
  "屋外 / ロケ地": "Outdoor / Location", "ライブ会場 / ホール": "Live venue / Hall", "ドーム / アリーナ": "Dome / Arena",
  コンベンションセンター: "Convention center", "劇場 / シアター": "Theater", その他: "Other",
};

/** よく使うタグの英訳（ベストエフォート。未知タグはそのまま表示）。 */
export const TAG_EN: Record<string, string> = {
  倉庫: "Warehouse", コンクリート: "Concrete", 鉄骨: "Steel frame", 天井高: "High ceiling",
  白ホリ: "Cyclorama", スタジオ: "Studio", 屋外: "Outdoor", 住宅: "House",
  古民家: "Traditional house", 廃墟: "Ruins", 工場: "Factory", 学校: "School",
  店舗: "Shop", 自然光: "Natural light", 駐車場: "Parking", 搬入口: "Loading dock",
  防音: "Soundproof", 屋上: "Rooftop", 和室: "Japanese room", 洋室: "Western room",
  会場: "Venue", ドーム: "Dome", 体育館: "Gymnasium", オフィス: "Office",
  キッチン: "Kitchen", プール: "Pool", 教会: "Church", 森: "Forest", 海: "Sea",
  川: "River", 公園: "Park", 夜景: "Night view",
  ロケーション: "Location", 交差点: "Intersection", 東京都: "Tokyo",
};

/**
 * EN版表示用に title/summary/description（英語フィールドで差し替え）と
 * 所在地・エリア・タグ（辞書ベースの機械変換）を英語化したシャローコピーを返す。
 * 英語フィールドが空の物件は日本語のまま = 段階的移行可。サーバーページの
 * データ取得直後に通せば、下流の PropertyCard 等は無改修で済む。
 * 注意: 関連物件スコアリング等のロジックには原文(raw)の方を渡すこと。
 */
/** textEn で英訳する自由記述の欄（英語ページに出るもの）。 */
export const TEXT_EN_FIELDS = [
  "studioType", "capacityNote", "powerVoltage", "availableDays", "bookingDeadline", "lightDirection",
  "scoutingFee", "extraFees", "prohibitedItems", "cancellationPolicy",
  "shootingHistory", "availableScenes", "surroundings", "interiorNotes",
] as const;
export type TextEnField = (typeof TEXT_EN_FIELDS)[number];
type TextEnSource = Partial<Record<TextEnField, string>> & {
  tags?: string[];
  textEn?: Record<string, { ja: string; en: string }>;
};

/** 辞書で英語にできるもの（スタジオ種類・タグ）は textEn を要らないとみなす。 */
function dictionaryEn(key: string, ja: string): string {
  if (key === "studioType") return STUDIO_TYPE_EN[ja] ?? "";
  if (key.startsWith("tag:")) return TAG_EN[ja] ?? "";
  return "";
}

/** 英訳が要る自由記述の一覧（キーと日本語）。空欄・辞書で訳せるものは除く。 */
export function textEnSources(p: TextEnSource): { key: string; ja: string }[] {
  const out: { key: string; ja: string }[] = [];
  for (const f of TEXT_EN_FIELDS) {
    const ja = (p[f] ?? "").trim();
    if (ja && !dictionaryEn(f, ja)) out.push({ key: f, ja });
  }
  for (const t of p.tags ?? []) {
    const ja = t.trim();
    if (ja && !dictionaryEn(`tag:${ja}`, ja) && !out.some((o) => o.key === `tag:${ja}`)) out.push({ key: `tag:${ja}`, ja });
  }
  return out;
}

/** 今の日本語に対する英訳（辞書 → textEn）。日本語が変わっていたら "" 。 */
export function textEnFor(p: TextEnSource, key: string, ja: string): string {
  const dict = dictionaryEn(key, ja);
  if (dict) return dict;
  const hit = p.textEn?.[key];
  return hit && hit.ja === ja ? hit.en : "";
}

export function localizeProperty<
  T extends Pick<
    Property,
    | "title"
    | "titleEn"
    | "summary"
    | "summaryEn"
    | "description"
    | "descriptionEn"
    | "prefecture"
    | "city"
    | "cityEn"
    | "area"
    | "tags"
    | "studioType"
    | "splatItems"
    | "address"
    | "addressEn"
    | "nearestStation"
    | "nearestStationEn"
    | "amenityNotes"
    | "amenityNotesEn"
    | "blueprints"
    | "availableHours"
    | "availableHoursEn"
    | "permitType"
    | "permitTypeEn"
    | "permitNotes"
    | "permitNotesEn"
    | "cover"
    | "gallery"
    | TextEnField
    | "textEn"
  >,
>(p: T, locale?: string): T {
  if (locale !== "en") return p;
  return {
    ...p,
    title: p.titleEn || p.title,
    summary: p.summaryEn || p.summary,
    description: p.descriptionEn || p.description,
    prefecture: PREFECTURE_EN[p.prefecture] || p.prefecture,
    city: p.cityEn || p.city,
    area: areaLabelEn(p.area),
    studioType: textEnFor(p, "studioType", p.studioType) || p.studioType,
    ...Object.fromEntries(
      TEXT_EN_FIELDS.filter((f) => f !== "studioType").map((f) => [f, textEnFor(p, f, p[f]) || p[f]]),
    ),
    tags: p.tags.map((t) => textEnFor(p, `tag:${t}`, t) || t),
    address: p.addressEn || p.address,
    nearestStation: p.nearestStationEn || p.nearestStation,
    availableHours: p.availableHoursEn || p.availableHours,
    permitType: p.permitTypeEn || p.permitType,
    permitNotes: p.permitNotesEn || p.permitNotes,
    cover: { ...p.cover, alt: p.cover.altEn || p.cover.alt },
    // 設備メモと図面ラベルも EN があれば差し替える（2026-09-21）。
    amenityNotes: Object.fromEntries(
      Object.entries(p.amenityNotes).map(([k, v]) => [
        k,
        (p.amenityNotesEn as Record<string, string> | undefined)?.[k] || v,
      ]),
    ) as Property["amenityNotes"],
    blueprints: p.blueprints.map((b) => ({ ...b, label: b.labelEn || b.label })),
    gallery: p.gallery.map((g) => ({ ...g, alt: g.altEn || g.alt })),
    splatItems: p.splatItems.map((it) => ({
      ...it,
      label: it.labelEn || it.label,
      saleDescription: it.saleDescriptionEn || it.saleDescription,
    })),
  };
}

export type PriceType = "hourly" | "flat" | "free";

export const PRICE_TYPE_LABEL: Record<PriceType, string> = {
  hourly: "時間単価（¥/HR）",
  flat: "撮影許可（時間に関わらず一定）",
  free: "無料（使用料なし）",
};

export const PRICE_TYPE_LABEL_EN: Record<PriceType, string> = {
  hourly: "Hourly rate (¥/HR)",
  flat: "Permit fee (regardless of duration)",
  free: "Free (no usage fee)",
};

export const STATUS_LABEL: Record<PropertyStatus, string> = {
  draft: "下書き",
  published: "公開中",
  archived: "アーカイブ",
};

export const VISIBILITY_LABEL: Record<PropertyVisibility, string> = {
  public: "一般公開",
  confidential: "機密（NDA限定）",
};

export const ANNOTATION_LABEL: Record<AnnotationKind, string> = {
  event: "イベント",
  parking: "駐車枠",
  loading: "搬入動線",
  measurement: "採寸",
};

/** Suggested studio types — used by the editor as a datalist, not enforced. */
export const STUDIO_TYPE_SUGGESTIONS = [
  "ハウススタジオ",
  "白ホリゾント",
  "黒ホリゾント",
  "ガレージ",
  "倉庫",
  "オフィス",
  "一軒家",
  "マンション / レジデンス",
  "商業店舗",
  "カフェ / レストラン",
  "屋外 / ロケ地",
  "工場",
  "ライブ会場 / ホール",
  "ドーム / アリーナ",
  "コンベンションセンター",
  "劇場 / シアター",
  "その他",
] as const;

/** Suggested areas — editor select の候補（自由入力も可）。 */
export const AREA_SUGGESTIONS = [
  "東京23区",
  "東京西エリア",
  "神奈川エリア",
  "千葉エリア",
  "埼玉エリア",
  "茨城エリア",
  "栃木・群馬エリア",
  "中部・東海エリア",
  "関西エリア",
  "その他",
] as const;

/** Token cost labels and per-plan monthly budgets. */
export const TOKEN_COST_LABEL: Record<TokenCost, string> = {
  1: "ハウス / 小規模",
  2: "中規模スタジオ",
  3: "広大なシーン",
  10: "Zepp級 / アリーナ",
  20: "大型ドーム / 複合施設",
};

export const TOKEN_COST_LABEL_EN: Record<TokenCost, string> = {
  1: "House / small",
  2: "Mid-size studio",
  3: "Expansive scene",
  10: "Arena / Zepp-class venue",
  20: "Large dome / multi-venue complex",
};

export function tokenCostLabel(t: TokenCost, locale?: string): string {
  return locale === "en" ? TOKEN_COST_LABEL_EN[t] : TOKEN_COST_LABEL[t];
}

/**
 * Monthly recurring token budget per plan.
 *
 * 単価は上位プランほど安くなること（逓減）を必ず維持する。以前は
 * individual ¥325 / studio ¥408 / team ¥497 と逆転しており、上位プランほど
 * トークンが割高＝アップグレードするほど損という設計になっていた。加えて
 * studio(10端末)で24トークンは1人あたり月2.4件しか閲覧できず、チーム商品
 * として実用に耐えなかった。端末数に見合う配分へ引き上げてある。
 *
 * 現行単価: individual ¥325 / studio ¥306 / team ¥248（月額 ÷ 本数）
 */
export const PLAN_TOKEN_BUDGET = {
  free: 0,       // free has no monthly budget — only the signup bonus below
  individual: 16,
  studio: 32,
  team: 120,
} as const;

/**
 * @deprecated トークンの単品購入は **2026-08-13 に廃止**。購入導線
 * （料金ページ／マイページのカード・Stripe Checkout・戻りルート）は全て撤去済みで、
 * この定数は「廃止前に支払われた分の付与（grantTokenPack）」と、
 * viewer-gate.tsx に残る旧ボタンの表示のためだけに残っている。
 * 新しい購入 UI をこの定数から生やさないこと。
 */
export const TOKEN_PACK = {
  tokens: 5,
  priceYen: 3000,
  /** 購入トークンの有効期間（月）。サブスク付与分と同じ1年運用。 */
  expiryMonths: 12,
} as const;

/**
 * List price (JPY, tax included, monthly billing) per paid plan. Kept in sync
 * with plan-cards.tsx and stripe-setup-prices/route.ts by convention — used
 * for the admin subscription-revenue estimate (actual billed amount may
 * differ for annual subscribers, who get the -20% discount).
 */
export const PLAN_LIST_PRICE_JPY = {
  free: 0,
  individual: 5200,
  studio: 9800,
  team: 29800,
} as const;

/** One-time bonus tokens granted at account creation. Currently only used by Free. */
export const SIGNUP_BONUS_TOKENS = 6;

/**
 * 3DGS data resale price by size class (per scan; "ドーム" is per zone/区画).
 * 標準ライセンスの下限。DECISION_LOG D-010 (2026-07-20) の改定ラダーに準拠。
 * 拡張ライセンス（放送・複数制作・商用）は applyExtendedLicensePricing が標準の2倍を適用する。
 *
 * キーは tokenCost (TOKEN_COST_VALUES) と同じ規模スケールを兼ねる。
 * D-010 の「大規模/特殊内装スタジオ ¥400,000」は、3 を「広大なシーン」に
 * 定義し直したことで段が合うようになり、この表に収まっている。
 */
export const DATA_SALE_PRICE: Record<TokenCost, number> = {
  1: 100_000,
  2: 250_000,
  3: 400_000,
  10: 800_000, // per 区画
  20: 1_200_000,
};

/** Reference location presets for the catalog "from X km" feature. */
export const REFERENCE_PRESETS = [
  { id: "shibuya",   label: "渋谷駅",   labelEn: "Shibuya Sta.",   lat: 35.6580, lng: 139.7016 },
  { id: "shinjuku",  label: "新宿駅",   labelEn: "Shinjuku Sta.",  lat: 35.6896, lng: 139.7006 },
  { id: "tokyo",     label: "東京駅",   labelEn: "Tokyo Sta.",     lat: 35.6812, lng: 139.7671 },
  { id: "roppongi",  label: "六本木駅", labelEn: "Roppongi Sta.",  lat: 35.6628, lng: 139.7314 },
  { id: "kichijoji", label: "吉祥寺駅", labelEn: "Kichijoji Sta.", lat: 35.7028, lng: 139.5800 },
  { id: "yokohama",  label: "横浜駅",   labelEn: "Yokohama Sta.",  lat: 35.4660, lng: 139.6225 },
  { id: "osaka",     label: "大阪駅",   labelEn: "Osaka Sta.",     lat: 34.7024, lng: 135.4959 },
] as const;

export type ReferencePresetId = (typeof REFERENCE_PRESETS)[number]["id"];

/** locale 対応の参照地点ラベル。プリセット id 一致時のみ。 */
export function presetLabel(id: string, locale?: string): string | null {
  const p = REFERENCE_PRESETS.find((r) => r.id === id);
  if (!p) return null;
  return locale === "en" ? p.labelEn : p.label;
}

// ─── Asset library ───────────────────────────────────────────────
export const assetKindSchema = z.enum(["image", "splat", "zip", "document"]);
export const assetStatusSchema = z.enum(["uploading", "ready"]);

export const assetSchema = z.object({
  id: z.string(),
  kind: assetKindSchema,
  status: assetStatusSchema.default("ready"),
  label: z.string().max(120).default(""),
  filename: z.string().default(""),
  ext: z.string().default(""),
  r2Key: z.string().default(""),
  url: z.string().default(""),
  size: z.number().int().min(0).default(0),
  contentType: z.string().default("application/octet-stream"),
  width: z.number().int().min(0).optional(),
  height: z.number().int().min(0).optional(),
  thumbnailUrl: z.string().default(""),
  tags: z.array(z.string().max(40)).default([]),
  uploadedAt: z.string().default(() => new Date().toISOString()),
});

export type AssetKind = z.infer<typeof assetKindSchema>;
export type AssetStatus = z.infer<typeof assetStatusSchema>;
export type Asset = z.infer<typeof assetSchema>;

export type UsageRestrictions = {
  noAlteration: boolean;
  noDestruction: boolean;
  noDarkThemes: boolean;
  credit: "none" | "required" | "hide_name";
  creditText: string;
};

/** 施設の利用条件を、購入画面に出す文の配列にする（制限なしなら空配列）。 */
export function usageRestrictionLines(r: UsageRestrictions | undefined, en = false): string[] {
  if (!r) return [];
  const out: string[] = [];
  if (r.noAlteration) out.push(en ? "Do not alter the venue (colors, decor, signage, etc.)." : "施設の改変（色・装飾・看板の変更など）を含む表現は不可");
  if (r.noDestruction) out.push(en ? "Do not depict the venue being destroyed, burned or ruined." : "施設が壊れる・燃える・廃墟化するなどの表現は不可");
  if (r.noDarkThemes) out.push(en ? "Not for works dealing with horror, crime or violence." : "ホラー・犯罪・暴力を扱う作品での利用は不可");
  if (r.credit === "required") out.push(en ? `Credit the venue in the work: ${r.creditText}` : `作品に施設名のクレジットが必要：${r.creditText}`);
  if (r.credit === "hide_name") out.push(en ? "Do not name the venue in the work." : "作品で施設名を出すことは不可");
  return out;
}
