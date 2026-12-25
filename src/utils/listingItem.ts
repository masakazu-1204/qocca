// listings の行 (Supabase) → 画面で使う形 (ListingItem) への変換。
// 2026/12/25: 一覧 (useListings) と、リンクから直接開いたとき (DetailPageWrapper) が別々に変換していて、
//   直接開くと説明文と出品者名が、一覧から開くとストーリーと選択肢セットが抜けていた。変換はここだけにする。
import { CATS } from "../constants/data";
import { CAT_COLORS } from "../constants/theme";

type SellerProfile = { display_name?: string | null; avatar_url?: string | null } | null | undefined;

export const toListingItem = (l: any, prof?: SellerProfile) => ({
  id: l.id,
  title: l.title,
  seller: prof?.display_name || "出品者",
  sellerIcon: "🐾",
  sellerAvatar: prof?.avatar_url || "",
  price: l.price,
  rating: 0,
  reviews: 0,
  tag: "",
  category: l.category,
  emoji: CATS.find(c => c.id === l.category)?.icon || "🐾",
  pet: l.pet_type,
  desc: l.description,
  creation_story: l.creation_story || "",
  delivery: l.delivery_days || "要相談",
  delivery_type: l.delivery_type || "data_only",
  bg: CAT_COLORS[l.category as keyof typeof CAT_COLORS] || "#F6ECE6",
  imageUrl: l.image_urls?.[0] || "",
  imageUrls: l.image_urls || [],
  seller_id: l.seller_id,
  created_at: l.created_at,
  favorite_count: l.favorite_count || 0,
  options: l.options || [],
  // Phase B: variant 関連 (DetailPage で参照)
  has_variants: l.has_variants === true,
  listing_variants: Array.isArray(l.listing_variants) ? l.listing_variants : [],
  // 選択肢から N 個選ぶ出品 (DetailPage が選択モードの判定に使う)
  choice_required_count: l.choice_required_count ?? null,
  choice_set_price: l.choice_set_price ?? null,
  // 送料は全タイプ (included/flat_rate/regional/methods/consultation) で DetailPage / 購入処理が参照する
  shipping_type: l.shipping_type || "included",
  shipping_fee: l.shipping_fee || 0,
  shipping_rates: Array.isArray(l.shipping_rates) ? l.shipping_rates : [],
  shipping_methods: Array.isArray(l.shipping_methods) ? l.shipping_methods : [],
  shipping_note: l.shipping_note || "",
  // 編集画面 (ListingEditModal) は DB の列名のまま読む。無いと空欄で開き、保存すると在庫と納期が消える
  description: l.description,
  delivery_days: l.delivery_days,
  stock_quantity: l.stock_quantity ?? null,
  status: l.status ?? null,
  image_urls: l.image_urls || [],
});
