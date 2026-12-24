// Gecen sure saati (v49 T-4): islem sikligi pencereleri, bekleme sinirlari ve sure butceleri icin. Bilgisayarin saati ileri ya da geri
// alininca (elle, ag saati esitlemesi, yaz saati) oynamaz: Date.now() ile acilan 10 sn'lik pencere saat 3 saat geri gidince 3 saat
// kapanmiyordu. Yalniz surec icinde karsilastirilir: diske yazilan ya da ekranda gorunen zaman Date.now() ile alinir.
export const monoNow = () => performance.now();
