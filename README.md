# 📚 Soru Tekrar

Android telefon ve tablet için **internetsiz** çalışan flash kart + quiz uygulaması.
Soru-cevap setlerini ders ders metin olarak (toplu veya tek tek) ekleyip çalışabilirsiniz.

## Kurulum (telefon / tablet)

1. Telefonda bu deponun **Releases** sayfasını açın: https://github.com/hekimoglu21/soru/releases/latest
2. **SoruTekrar.apk** dosyasını indirip açın.
3. Android "bilinmeyen kaynaklardan yükleme" izni isterse tarayıcınıza/dosya yöneticinize bu izni verin.
4. Kurulumdan sonra internet gerekmez (uygulamanın internet izni bile yoktur).

## Soru metni formatı

Flash kartlar ve quiz soruları **ayrı ayrı** eklenir; flash karta eklenen sorular quizde çıkmaz.

**Flash kart:**
```
Soru 1: ... ne ad verilir? Cevap: Veri.
Soru: ... ne denir?
Cevap: Enformasyon.
```

**Quiz (çoktan seçmeli):** "Cevap:" satırı quizde gösterilmez, sadece doğru şıkkı belirler.
```
Soru 1: ... azalmaya ne ad verilir?
A) Tüketici fazlası
B) Dara kaybı
C) Üretici fazlası
D) Fırsat maliyeti
Cevap: B
```

- Cevap; harf (`Cevap: B`), harf ve metin (`Cevap: B) Dara kaybı`) ya da şıkkın metni olabilir. 2 ile 8 arası şık olabilir.
- Birden fazla dersi tek seferde eklemek için ana sayfadaki **Toplu içe aktar**'ı kullan ve her dersin başına
  `Ders: Ders Adı` yaz. Örnek: [`ornekler/ornek-sorular.txt`](ornekler/ornek-sorular.txt)
- Metni yapıştırabilir veya `.txt` / `.docx` / `.doc` dosyası seçebilirsin.

## Özellikler

- **Flash kart:** Dokununca çevrilen kartlar, sağ üstte kart numarası/toplam, “Bildim / Bilmedim”, kaydırma hareketi,
  cevap→soru modu, tur sonunda bilinmeyenleri tekrar çalışma.
- **Quiz:** Kendi yazdığın çoktan seçmeli sorular, istersen şıkları karıştırma, yanlışları tekrar çözme.
- **Özet:** Her derse bir veya birden çok özet (.docx, .doc, .txt, .md, .json). Başlıklar, kalın yazılar, listeler ve tablolar
  korunur. Yazı boyutu ayarı, içindekiler, özet içinde arama, okuma ilerleme çubuğu; kaldığın yer hatırlanır.
- **Takip:** Üst üste 3 kez doğru bilinen soru “öğrenildi” sayılır. “Zor olanlar”, “Öğrenilmemiş” ve
  “Hiç çalışılmamış” filtreleri var.
- Tüm dersleri karışık çalışma, soru arama/düzenleme/silme, soruları metin olarak dışa aktarma.
- **Yedek:** Ayarlar → Yedek al / geri yükle (telefon ↔ tablet aktarımı için; özetler dahil).
- Telefon ve tablet uyumlu, karanlık mod destekli.

## Geliştirici notu

- Uygulamanın tamamı `app/src/main/assets/www` (HTML/CSS/JS); `index.html` bilgisayarda tarayıcıda da açılabilir.
- APK her `push`'ta GitHub Actions (`.github/workflows/apk.yml`) ile derlenir ve Releases'a eklenir.
- Güncellemelerin üst üste kurulabilmesi için APK sabit bir anahtarla imzalanır. Anahtar depoda değil,
  GitHub Secrets'ta durur: `SIGNING_KEYSTORE_BASE64` (keystore'un base64 hali, alias `soru`) ve
  `SIGNING_PASSWORD`. Bunlar yoksa APK geçici debug anahtarıyla imzalanır.
