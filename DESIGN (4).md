# DESIGN.md

## Karakter

- **Sakin ve ferah.** Bol boşluk, az çizgi. Ayrım kenarlıkla değil zemin tonu ve yumuşak gölgeyle yapılır.
- **Yumuşak geometri.** Her şey yuvarlak: kartlar büyük radius, butonlar tam hap.
- **Renk içerikten gelir.** Arayüz nötrdür (gri, beyaz, siyah). Renk yalnızca proje kartlarının
  pastel zemininde, üretilen görsellerde ve durum etiketlerinde görünür.
- **Tek güçlü aksiyon.** Her ekranda tek siyah dolu buton vardır; diğerleri çerçeveli.

## Token'lar

```css
:root {
  /* zemin ve yüzey */
  --bg: #F3F4F6;            /* sayfa */
  --surface: #FFFFFF;       /* kart */
  --surface-muted: #ECEDF0; /* kart içi kart, pasif alan */

  /* metin */
  --ink: #17181C;
  --ink-2: #6B7280;         /* ikincil */
  --ink-3: #9CA3AF;         /* üçüncül, meta */

  /* çizgi */
  --line: #E5E7EB;
  --line-dashed: #D1D5DB;

  /* vurgu */
  --accent: #E8703A;        /* yalnızca küçük etiketler */
  --live: #EF2D2D;          /* "üretiliyor" */
  --ok: #1F9D61;
  --danger: #D93025;

  /* pastel proje zeminleri (üstten alta gradyan) */
  --pastel-blue: linear-gradient(180deg, #BBD9FB 0%, #9CC6F5 100%);
  --pastel-peach: linear-gradient(180deg, #FFC2A1 0%, #FF9F73 100%);
  --pastel-green: linear-gradient(180deg, #BDEBD0 0%, #8FD9B0 100%);
  --pastel-lilac: linear-gradient(180deg, #DCD3FB 0%, #BBAAF3 100%);
  --pastel-yellow: linear-gradient(180deg, #FFE7A8 0%, #FFD36B 100%);

  /* radius */
  --r-sm: 12px;   /* küçük görsel, input */
  --r-md: 20px;   /* iç kart, görsel */
  --r-lg: 28px;   /* ana kart */
  --r-pill: 999px;

  /* gölge */
  --shadow-card: 0 1px 2px rgba(16,24,40,.04), 0 8px 24px rgba(16,24,40,.05);
  --shadow-float: 0 2px 6px rgba(16,24,40,.06), 0 16px 40px rgba(16,24,40,.10);

  /* boşluk: 4'ün katları */
  --s-1: 4px; --s-2: 8px; --s-3: 12px; --s-4: 16px;
  --s-5: 24px; --s-6: 32px; --s-7: 48px; --s-8: 64px;
}
```

Karanlık tema kapsam dışı.

## Tipografi

Geometrik, yumuşak bir sans. Varsayılan: **Plus Jakarta Sans** (Türkçe karakterleri destekler),
yedek `system-ui, sans-serif`. Tek aile, ağırlıkla hiyerarşi.

| Rol | Boyut / satır | Ağırlık | Renk |
|---|---|---|---|
| Sayfa başlığı | 28 / 34 | 700 | `--ink` |
| Kart başlığı | 20 / 26 | 600 | `--ink` |
| Öğe başlığı | 16 / 22 | 600 | `--ink` |
| Gövde | 15 / 22 | 400 | `--ink` |
| İkincil | 14 / 20 | 400 | `--ink-2` |
| Meta | 13 / 18 | 400 | `--ink-3` |
| Etiket (üst küçük) | 12 / 16, büyük harf, harf aralığı .06em | 700 | `--accent` |

Sayılar için `font-variant-numeric: tabular-nums`. Metin sola hizalı; yalnızca kart altı başlıkları
(proje adı gibi) ortalanır.

## Yerleşim

- İçerik genişliği en fazla **1120px**, ortalı. Yan boşluk masaüstünde 32px, mobilde 16px.
- Üstte **yüzen hap navigasyon**: sayfa üstünden 16px aşağıda, ortalı, `--surface`, `--r-pill`,
  `--shadow-float`. Mobilde aynı hap ekranın altına iner (referanstaki gibi).
- Kartlar arası 24px, kart içi dolgu 24px (mobilde 20px).
- Kırılımlar: `<640` tek sütun, `640-1023` iki sütun, `≥1024` üç-dört sütun.
- Zemin her zaman `--bg`; içerik her zaman bir kartın içinde durur.

## Bileşenler

### Buton

Hepsi tam hap, yükseklik 44px (küçük: 36px), yatay dolgu 20px, 15px / 600, ikon solda 18px.

| Tür | Görünüm | Kullanım |
|---|---|---|
| Birincil | `--ink` zemin, beyaz metin | Ekrandaki tek ana aksiyon |
| İkincil | `--surface` zemin, 1px `--line`, `--ink` metin | Yan aksiyonlar |
| Hayalet | zeminsiz, `--ink-2` metin | Üçüncül, iptal |
| İkon | 40px daire, ikincil ile aynı | Tek ikonlu aksiyon |

Hover: birincil %90 opaklık; ikincil `--surface-muted`. Basılı: `scale(.98)`. Devre dışı: %40 opaklık.
Odak: 2px `--ink` halka, 2px boşlukla.

### Kart

`--surface`, `--r-lg`, `--shadow-card`, kenarlık yok. Kart içindeki ikincil bloklar
`--surface-muted` ve `--r-md` kullanır, gölgesiz.

### Öne çıkan kart (hero)

Referanstaki "Today" kartının karşılığı. Yapı: üstte turuncu küçük etiket, altında başlık,
altında ikincil satır, en altta buton sırası; sağda küçük yuvarlak köşeli görsel (72px, `--r-md`).

### Klasör kartı (proje)

Referanstaki gezi klasörlerinin karşılığı; her proje bir klasördür.

- Dış kap: `--surface-muted`, `--r-lg`, dolgu 16px.
- Üstte klasör görseli: pastel gradyan, `--r-md`, 4:3. Sol üstte klasör sekmesi çıkıntısı.
- Klasörün içinden taşan **3 küçük görsel** (projenin ref görselleri), hafif döndürülmüş
  (−6°, 0°, +6°), beyaz 2px kenarlı, `--r-sm`, üst üste binmiş.
- Klasörün ön yüzünde buzlu cam şerit (`backdrop-filter: blur(12px)`, beyaz %35).
- Sol altta oyun ikonu (28px daire), sağ altta durum etiketi.
- Altında ortalı proje adı (öğe başlığı) ve meta satırı ("Puzzle · 5 sahne").
- Pastel renk proje kimliğinden sırayla atanır; aynı proje hep aynı renkte kalır.
- Hover: kart 2px yukarı, görseller biraz daha açılır (200ms).

### Boş "yeni" kartı

Klasör kartıyla aynı ölçü. Klasör biçiminde 1.5px kesikli `--line-dashed` çerçeve, ortada 44px
siyah daire içinde beyaz artı. Altında başlık ve tek satır açıklama.

### Durum etiketi

Hap, yükseklik 24px, 12px / 600.

| Durum | Görünüm |
|---|---|
| Üretiliyor | `--live` zemin, beyaz metin, solda yanıp sönen beyaz nokta |
| Hazır | beyaz %70 + blur, `--ink-2` metin |
| Onaylandı | `--ink` zemin, beyaz metin |
| Hata | beyaz zemin, `--danger` metin, 1px `--danger` kenarlık |

### Segment seçici

Hap biçiminde kap (`--surface`, 1px `--line`), içinde eşit genişlikte seçenekler. Seçili olan
`--ink` zemin, beyaz metin/ikon, kendi hap radius'u ile. Sahne sayısı, stil, hook tipi ve
grid/liste geçişi bununla yapılır.

### Girdi alanı

Yükseklik 52px, `--r-pill`, `--surface`, 1px `--line`, solda ikon. Odakta kenarlık `--ink`.
App Store linki alanı öne çıkan kartın içinde, birincil buton alanın sağına gömülü.

### Yükleme alanı

Kesikli çerçeveli kutu (`--r-md`), ortada ikon + tek satır metin. Sürükleme sırasında zemin
`--surface-muted`.

### Navigasyon hapı

Öğeler 44px daire ikon butonlar. Aktif öğe `--surface-muted` daire içinde `--ink` ikon; pasifler
`--ink-3`. Masaüstünde ikonun yanında etiket görünür.

### Telefon çerçevesi

Önizleme için. 9:16 iç alan, 40px dış radius, 8px siyah çerçeve, `--shadow-float`. İçinde playable
iframe olarak çalışır. Masaüstünde yükseklik en fazla 640px.

### İlerleme

Üretim adımları için dikey liste: her satırda 20px durum simgesi (bekliyor: boş daire, sürüyor:
dönen halka, bitti: siyah daire içinde beyaz tik), adım adı ve sağda süre. İnce çubuk yerine
iskelet (shimmer) yer tutucular kullan: üretilecek görselin yerinde `--surface-muted` blok.

## Ekranlar

### 1. Ana sayfa / Girdi

- Üstte selamlama başlığı ve meta satırı ("3 proje · 14 sahne").
- Öne çıkan kart: etiket "YENİ PLAYABLE", başlık "Bir App Store linki yapıştır", link girdi alanı,
  altında ikincil butonlar: "Görsel yükle", "Logo yükle".
- "Projelerin" başlığı, sağında grid/liste segment seçici.
- Klasör kartları ızgarası (masaüstünde 4 sütun), sonda boş "Yeni proje" kartı.

### 2. Storyboard

İki sütun (masaüstü), mobilde alt alta.

- **Sol (360px, yapışkan):** Oyun özeti kartı: ikon, ad, tür, sanat stili, palet (renk noktaları),
  core loop cümlesi; hepsi düzenlenebilir. Altında ayarlar kartı: sahne sayısı, stil, hook tipi
  segment seçicileri ve birincil buton "Storyboard üret".
- **Sağ:** Sahne kartları ızgarası (3 sütun). Her sahne kartı: 9:16 ref görsel (`--r-md`), sol
  üstünde sahne numarası hapı, sağ üstünde durum etiketi; altında rol etiketi (turuncu küçük:
  "HOOK", "ÖĞRETİCİ"), amaç cümlesi, oyuncu aksiyonu (ikincil metin); en altta "Onayla"
  (ikincil → onaylanınca siyah) ve "Yeniden üret" (ikon buton).
- Sayfa altında yüzen çubuk: "3/5 sahne onaylandı" + birincil buton "Playable üret".

### 3. Önizleme

- **Sol:** Telefon çerçevesinde çalışan playable. Altında "Baştan oynat" ikon butonu.
- **Sağ:** Kart yığını: QR kod kartı ("Telefonunda oyna"), üretim adımları (ilerleme listesi),
  asset özeti (sprite küçük görselleri, ses dosyaları için oynat butonları), indirme kartı
  (birincil "HTML indir", meta olarak dosya boyutu).

## Hareket

- Süre 150-250ms, eğri `cubic-bezier(.2,.8,.2,1)`. Yalnızca `transform` ve `opacity`.
- Kartlar girişte 8px aşağıdan, 40ms aralıkla sırayla belirir.
- Üretilen görsel iskeletin yerine yumuşak geçişle (300ms) gelir.
- `prefers-reduced-motion` açıksa geçişler kapatılır, yanıp sönen nokta sabit kalır.

## İkonlar ve görseller

- Çizgi ikon seti, 1.75px kalınlık, yuvarlak uçlar (Lucide veya benzeri). Tek set kullan.
- Emoji arayüz metninde kullanılmaz.
- Tüm görseller yuvarlak köşeli; kare köşeli görsel yok.
- Üretilmiş görseller dışında stok fotoğraf veya illüstrasyon eklenmez.

## Erişilebilirlik

- Metin kontrastı en az 4.5:1. Pastel zemin üzerine doğrudan metin yazılmaz; metin beyaz veya
  buzlu cam bir yüzeyin üstünde durur.
- Tıklanabilir alan en az 44×44px.
- Durum yalnızca renkle anlatılmaz; etiket metni her zaman vardır.
- Tüm kontroller klavyeyle erişilebilir, odak halkası görünür.

## Yapma

- Kartlara kenarlık ve gölgeyi birlikte verme.
- Bir ekranda birden fazla siyah dolu buton kullanma.
- Arayüz öğelerinde (buton, nav, başlık) pastel veya turuncu zemin kullanma; turuncu yalnızca
  küçük etiket metnidir.
- Keskin köşe, ince gri çerçeveli tablo, yoğun bilgi panosu görünümü.
- Gradyanlı metin, neon renk, cam efektini klasör şeridi ve durum etiketi dışında kullanma.
