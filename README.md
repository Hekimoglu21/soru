# 📚 Soru Tekrar

Android telefon ve tablet için **internetsiz** çalışan flash kart + quiz uygulaması.
Soru-cevap setlerini ders ders metin olarak (toplu veya tek tek) ekleyip çalışabilirsiniz.

## Kurulum (telefon / tablet)

1. Telefonda bu deponun **Releases** sayfasını açın: https://github.com/hekimoglu21/soru/releases/latest
2. **SoruTekrar.apk** dosyasını indirip açın.
3. Android "bilinmeyen kaynaklardan yükleme" izni isterse tarayıcınıza/dosya yöneticinize bu izni verin.
4. Kurulumdan sonra internet gerekmez (uygulamanın internet izni bile yoktur).

## Soru metni formatı

```
Soru 1: ... ne ad verilir? Cevap: Veri.
Soru: ... ne denir?
Cevap: Enformasyon.
```

- Her soru satır başında `Soru:` / `Soru 1:` ile başlar, cevap `Cevap:` ile verilir (aynı ya da alt satırda).
- Birden fazla dersi tek seferde eklemek için ana sayfadaki **Toplu içe aktar**'da her dersin başına
  `Ders: Ders Adı` satırı yazın. Örnek: [`ornekler/ornek-sorular.txt`](ornekler/ornek-sorular.txt)
- Metni yapıştırabilir veya `.txt` dosyası seçebilirsiniz.

## Özellikler

- **Flash kart:** Dokununca çevrilen kartlar, “Bildim / Bilmedim”, kaydırma hareketi, cevap→soru modu,
  tur sonunda bilinmeyenleri tekrar çalışma.
- **Quiz:** Çoktan seçmeli (şıklar dersin diğer cevaplarından otomatik), yazılı (küçük yazım hataları ve
  Türkçe karakter farkları tolere edilir) veya karışık; yanlışları tekrar çözme.
- **Takip:** Üst üste 3 kez doğru bilinen soru “öğrenildi” sayılır. “Zor olanlar”, “Öğrenilmemiş”,
  “Hiç çalışılmamış” filtreleri.
- Tüm dersleri karışık çalışma, soru arama/düzenleme/silme, dersi metin olarak dışa aktarma.
- **Yedek:** Ayarlar → Yedek al / geri yükle (telefon ↔ tablet aktarımı için).
- Telefon ve tablet uyumlu, karanlık mod destekli.

## Geliştirici notu

- Uygulamanın tamamı `app/src/main/assets/www` (HTML/CSS/JS); `index.html` bilgisayarda tarayıcıda da açılabilir.
- APK her `push`'ta GitHub Actions (`.github/workflows/apk.yml`) ile derlenir ve Releases'a eklenir.
- Güncellemelerin üst üste kurulabilmesi için APK sabit bir anahtarla imzalanır. Anahtar depoda değil,
  GitHub Secrets'ta durur: `SIGNING_KEYSTORE_BASE64` (keystore'un base64 hali, alias `soru`) ve
  `SIGNING_PASSWORD`. Bunlar yoksa APK geçici debug anahtarıyla imzalanır.
