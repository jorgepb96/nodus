import { RELEASE_5_20_0_HIGHLIGHTS } from './releaseNotes5200';
import { RELEASE_5_20_1_HIGHLIGHTS } from './releaseNotes5201';
import { RELEASE_5_21_0_HIGHLIGHTS } from './releaseNotes5210';
import { RELEASE_5_22_0_HIGHLIGHTS } from './releaseNotes5220';
import { RELEASE_5_19_1_HIGHLIGHTS } from './releaseNotes5191';
import { RELEASE_5_19_0_HIGHLIGHTS } from './releaseNotes5190';
import { RELEASE_5_18_1_HIGHLIGHTS } from './releaseNotes5181';
import { RELEASE_5_18_0_HIGHLIGHTS } from './releaseNotes5180';
import { RELEASE_5_17_1_HIGHLIGHTS } from './releaseNotes5171';
import { RELEASE_5_17_0_HIGHLIGHTS } from './releaseNotes5170';
import { RELEASE_5_16_1_HIGHLIGHTS } from './releaseNotes5161';
import { RELEASE_5_16_0_HIGHLIGHTS } from './releaseNotes5160';
import { RELEASE_5_15_4_HIGHLIGHTS } from './releaseNotes5154';
import { RELEASE_5_15_3_HIGHLIGHTS } from './releaseNotes5153';
import { RELEASE_5_15_2_HIGHLIGHTS } from './releaseNotes5152';
import { RELEASE_5_15_1_HIGHLIGHTS } from './releaseNotes5151';
import { RELEASE_5_15_0_HIGHLIGHTS } from './releaseNotes5150';
import { RELEASE_5_14_1_HIGHLIGHTS } from './releaseNotes5141';
import { RELEASE_5_14_0_HIGHLIGHTS } from './releaseNotes5140';
import { RELEASE_5_13_0_HIGHLIGHTS } from './releaseNotes5130';
import { RELEASE_5_12_0_HIGHLIGHTS } from './releaseNotes5120';
import { RELEASE_5_12_1_HIGHLIGHTS } from './releaseNotes5121';
import { RELEASE_5_11_1_HIGHLIGHTS } from './releaseNotes5111';
import { RELEASE_5_11_0_HIGHLIGHTS } from './releaseNotes5110';
import { RELEASE_5_10_0_HIGHLIGHTS } from './releaseNotes5100';
import { RELEASE_5_9_0_HIGHLIGHTS } from './releaseNotes590';
import { RELEASE_5_8_1_HIGHLIGHTS } from './releaseNotes581';
import { RELEASE_5_8_0_HIGHLIGHTS } from './releaseNotes580';
import { RELEASE_5_7_4_HIGHLIGHTS } from './releaseNotes574';
import { RELEASE_5_7_3_HIGHLIGHTS } from './releaseNotes573';
import { RELEASE_5_6_0_HIGHLIGHTS } from './releaseNotes560';
import { RELEASE_5_7_0_HIGHLIGHTS } from './releaseNotes570';
import { RELEASE_5_7_2_HIGHLIGHTS } from './releaseNotes572';
import { RELEASE_5_4_0_ADDITIONS } from './releaseNotes540';
import { RELEASE_5_4_2_HIGHLIGHTS } from './releaseNotes542';
import { RELEASE_5_4_3_HIGHLIGHTS } from './releaseNotes543';
import { RELEASE_5_4_4_HIGHLIGHTS } from './releaseNotes544';
import { RELEASE_5_5_0_HIGHLIGHTS } from './releaseNotes550';
import { RELEASE_5_4_5_HIGHLIGHTS } from './releaseNotes545';
const RELEASE_3_0_4_TR: string[] = [
  "Bir MCP istemcisi Deep Research raporlarını sıraya alabiliyor. Şimdiye dek rapor isteyen istemci, çağrıyı üretimin tamamı boyunca açık tutmak zorundaydı — her şeyin zaman aşımına uğrayabileceği birkaç dakika — ve uygulamadan sizin başlattığınız bir raporla çakışabiliyordu. Artık raporu sıraya alıp istediği zaman durumunu soruyor: Nodus'un pencereyle paylaştığı tek bir üretim şeridi var, yani asla iki rapor aynı anda çalışmıyor; kuyruk şeridi bir istemciden gelenleri MCP rozetiyle işaretliyor ve Nodi biri bittiğinde ya da başarısız olduğunda sizi uyarıyor, çünkü onu isteyen taraf çoktan bağlantısını kesmiş olabilir. Her iş, sıraya alındığı kasaya bağlı kalıyor ve kasa değiştirmek başka bir kasayı bekleyen ne varsa iptal ediyor.",
  "Başarısız bir görsel başka bir motorla yeniden denenebiliyor. Yeniden deneme, az önce reddeden görselde kayıtlı sağlayıcıyı ve modeli yeniden kullanıyordu; böylece «görsel üretilemedi» durumunda takılı kalan bir rapor hep aynı motora dönüyor, Ayarlar'dan sağlayıcıyı değiştirmek de işe yaramıyordu. Artık motor, istediğiniz şeyden ya da Ayarlar'dan geliyor: başarısız bir görsel güncel varsayılanla açılıyor, üretilmiş olan kendi motorunu koruyor ve tasarım penceresi, tüm kataloğu görsel başına fiyatıyla listeleyen bir model seçici kazanıyor; alt bilgi de düğmenin neyi kullanacağını söylüyor. Ayrıca başarısızlığın gerçek nedeni, kendisiyle çelişen genel bir başlığın altında kalmak yerine mesajın başına geçiyor ve yedi dilin tamamına çevriliyor.",
  "Argüman haritası, iyi bağlanmış bir fikri olduğu gibi çiziyor. Merkezî bir fikri açmak onu bir yıldıza düzleştiriyordu: gezinti, fikirleri önem sırasına dizmeden önce veritabanı sırasına göre kırpıyordu, dolayısıyla en güçlü tartışmalarından bazıları sessizce eleniyordu; üstelik yalnızca kendi geçtiği bağlantıları saklıyordu, yani hangi derinliği ayarlarsanız ayarlayın hiçbir dal çatallanamıyordu. Artık önce en güçlü bağlantıdan genişliyor, gösterdiği fikirler arasındaki bütün bağlantıları koruyor, her düzeyi tartışmalar, destekler ve geri kalanlar arasında paylaştırıyor —tüm yerleri tartışmalara bırakmak yerine— ve başlık, fikrin gerçek bağlantı sayısını ve çizilmeden kalan bağlantı sayısını veriyor.",
];

const RELEASE_3_0_3_TR: string[] = [
  "Raporlar Deep Research'ten toplu olarak, kendi kartından da çıkabiliyor. Galerinin ürettiği her şey şimdiye dek okuyucudan geçerek teker teker çıkıyordu: otuz raporluk bir kitaplık otuz kaydetme penceresi demekti ve bir kartı önce açmadan indiremiyordunuz. Artık başlıktaki İndir düğmesi seçim kipini —tümünü seç dahil— yeniden kullanıyor, Markdown, PDF ya da her ikisini seçmenize izin veriyor ve tek bir ZIP veriyor; ayrıca her kart ve her satır kendi indirme simgesini kazanıyor. PDF'ler ilerleme çubuğu eşliğinde teker teker yazdırılıyor, çünkü bu geçiş bir dakika sürebiliyor ve sessiz geçen bir dakika donma gibi görünüyor.",
  "Bir raporun görsel tasarımı artık sahneyi size önerebiliyor. «Yapay zekâ ile öner», raporun kendi özetinden yazılmış görsel bir betimlemeyi istem kutusuna akıtıyor — üreticinin kendisi için yazacağı, şimdiye dek hiç görmediğiniz betimlemenin ta kendisi. Düzenleyebilirsiniz ve onunla üretim yapana kadar hiçbir şey kaydedilmiyor.",
  "Bir seslendirmeyi iptal etmek artık gerçekten iptal ediyor. Düğme görünür hiçbir şey yapmıyordu: iş bölümün sonuna kadar sürüyor —dakikalarca bekleme, ses hiç yanıt vermezse sonsuza kadar— ve ardından oturumun geri kalanında, baştan başlamanın hiçbir yolu olmadan takılı kalıyordu. Artık tıklama anında karşılık buluyor, işlenmekte olan parça bırakılıyor ve yerel bir ses, kimsenin dinlemeyeceği bir seslendirmeyi bitirmek için bir çekirdeği tüketmeyi bırakıyor.",
];

const RELEASE_3_0_2_TR: string[] = [
  "Deep Research artık destekleyebileceğinden fazlasını iddia etmiyor. Her kaynak gösterimi, kaynağın gerçekte ne söylediğine karşı denetleniyor; desteklemeyen gösterim metinden de kaynakçadan da siliniyor. Yazan taraf artık aktardığı şeyin gerçek içeriğini alıyor — her fikrin ifadesi, her araştırma boşluğunun iddiası, bir tartışmada hangi tarafı kimin savunduğu ve her pasajın sayfasıyla birlikte birebir metni —, böylece yazarlar arasındaki anlaşmazlıklar geçerken anılmak yerine adlarıyla tartışılıyor. Raporun bildirdiği kapsam, atanan değil gerçekten atıf yapılan kapsamdır.",
  "Yeni bir panel, hangi ifadeleri aktarmadan önce denetlemeniz gerektiğini gösteriyor. Denetimi geçen kaynak gösterimlerinin üçte biri yalnızca kısmen destekleniyor: kaynak, cümlenin iddia ettiğinden daha zayıf bir sürümü destekliyor. Rapor bunları kaynağının metniyle ve açılacak yazar ve yılla birlikte listeliyor; böylece bir raporu denetlemek, eserlerin tamamını okumaktan birkaç çifti karşılaştırmaya iniyor.",
  "Argüman haritası ve tartışmalar artık pencereyi dondurmuyor. On binlerce ögeyi tek seferde çiziyor ve açtığınızda uygulamanın tamamı bir iki saniye kilitleniyordu; artık siz kaydırdıkça parça parça çiziliyor. Harita ayrıca tümden açılmak yerine dal dal açılıyor; böylece bir argüman hattını yerinizi kaybetmeden izleyebiliyorsunuz.",
  "Röportaj yapılan karakterler ezber okumak yerine konuşuyor. Tanıtım modunda karakter künyesini yüksek sesle okuyarak yanıt veriyorlardı; artık kendi sesleriyle, kendi mizaçları ve suskunluklarıyla, gerçek bir röportajdaki gibi yanıt veriyorlar.",
  "Nodus ile gelen Codex çalışma zamanı artık görsel de üretiyor; ChatGPT aboneliğiniz bağlıysa ek bir anahtar ayarlamadan illüstrasyon oluşturabilirsiniz. Google ile üretim de yeniden çalışıyor: artık kabul etmediği bir görsel biçimi isteniyordu.",
  "macOS güncellemeleri yeniden kendiliğinden kuruluyor. Nodus yeni sürümü indiriyor, ardından bir türlü kapanmıyordu; kurulum programı sonsuza kadar bekliyor, zorla kapattığında da onu yanında götürüyordu ve tek bir uyarı olmadan eski sürümde açılıyordun. Artık kapanma her zaman tamamlanıyor, zorla çıksan bile kurulum işini bitiriyor ve bir güncelleme kurulamazsa Nodus sessizce yeniden denemek yerine açılışta bunu söylüyor.",
];

const RELEASE_3_0_1_TR: string[] = [
  "Eskiden takılan bölümler artık anında açılıyor. Grafik, argüman haritası, tartışmalar, okuma rotası ve yazar dosyaları tüm kütüphaneyi dolaşarak yükleniyor ve bu sırada uygulamanın tamamını donduruyordu; artık yalnızca gösterdiklerini istiyorlar. Yaklaşık 10.000 fikirlik bir kasada grafik 2,7 saniyelik donmuş pencereden 0,2 saniyenin altına indi.",
  "Nodi söyleyecek bir şeyi yokken duruşunu koruyor, olduğu anda yeniden hareket ediyor. Animasyonu hiç durmuyordu, uygulama boştayken bile: bu sürekli olarak yarım çekirdeğe mal oluyor ve makineyi ısıtıyordu. Artık son etkinlikten birkaç saniye sonra duruluyor; imleç üzerine gelince, durum değişince veya bir bildirim gelince uyanıyor. Hiçbir animasyon kaldırılmadı.",
  "PDF'lerden çıkarılan metin önbelleği artık sınırlı. Yazılıyor ama hiç budanmıyordu ve kasa dosyasının dörtte birine ulaşıyordu; üstelik bu dosya her yedeğe olduğu gibi kopyalanıyor. Artık en yenisi korunarak 64 MB ile sınırlı; hiçbir şey kaybolmuyor, çünkü atılan metin gerektiğinde PDF'inden yeniden çıkarılıyor.",
];

const RELEASE_3_1_0_TR: string[] = [
  "Bir kasa bir sunucuda yaşayabilir ve olduğu gibi bilgisayarınıza kopyalanabilir. Kasayı oluştururken her zamanki gibi yerel ile bağlı arasında seçim yaparsınız. Sunucunun adresini ve kimlik bilgilerinizi yazar, erişiminiz olan alanı indirirsiniz. Diskinizde gerçek bir veritabanıdır, yani her şey aynı çalışır, bağlantı yokken de. Arka planda kendi kendine güncellenir.",
  "Her hesabın her alanda bir erişim düzeyi vardır ve bu düzey işinizin nerede biteceğine karar verir. Okuma erişiminde, yazdığınız ya da ürettiğiniz her şey bilgisayarınızda kalır ve asla dışarı çıkmaz. Yazma erişiminde notlarınız ve raporlarınız, sahibi bir sonraki bağlanışında ana kasaya gider, o zamana kadar ekran kaç değişikliğin beklediğini söyler. Erişiminiz geri alınırsa kasa bilgisayarınızda olduğu gibi kalır ve yalnızca eşitlenmeyi bırakır. Artık soybilim, öğretim, çalışma ve veritabanı kasaları da paylaşılabiliyor.",
  "Bu bilgisayar sunucu olabilir, Docker ya da alan adı olmadan. Ayarlar’da temel modu seçersiniz ve Nodus sunucuyu kendi başına başlatır. Kart her an kimin erişebileceğini söyler, yalnızca bu bilgisayar, yerel ağınız ya da Tailscale ağınız, ve hiçbir şeyi şifresiz sunmaz. Telefonu bağlamak için birbirine benzeyen harfler içermeyen kısa ve okunaklı bir kod var.",
  "Gizlilik politikasının gömmeler hakkında söylediğini düzelttik. Asla yüklenmediklerini söylüyordu ve paylaşılan anlamsal arama geldiğinden beri bu artık doğru değildi. Fikirlerin vektörleri gerçekten yolculuk ediyor, böylece bir kopyadan ya da telefondan anlama göre arama yapabiliyorsunuz. Belge artık bunu söylüyor ve yeni bir düğme, «Anlamsal vektörleri dahil et», bunu gerçekten durduruyor. Ayrıca paylaşılan bir çalışma ya da öğretim kasası artık ders kayıtlarını, denemeleri ve notları göndermiyor.",
];

const RELEASE_3_2_0_TR: string[] = [
  "Bir Nodus sunucusunda anlama göre arama yapmak artık sunucuyu başka kimseye yanıt veremez hâle getirmiyor. Şimdiye kadar bir arama hesaplanırken diğer bütün istekler sırasını bekliyordu. Bu hesaplama artık ayrı iş parçacıklarında çalışıyor ve sunucu yanıt vermeyi sürdürüyor. Özellikle birkaç kişi aynı anda sorguladığında fark ediliyor.",
  "Sunucu artık körlemesine bellek ayırmıyor. Boyutu ne olursa olsun yayımlanmış üç kasayı bellekte tutuyordu, bu da büyük bir külliyatta bir gigabaytı aşıyordu. Sınır artık kasa sayısıyla değil bellekle ölçülüyor. Sunucuyu yöneten kişi, makinesinde yer varsa bu sınırı yükseltebilir.",
  "Deep Research kuyruğu artık nerede olduğunu söylüyor. Oluşturulmakta olan rapor gerçek yüzdesini gösteren bir çubuk taşıyor, bekleyenler ise önlerinde kaç rapor olduğunu belirtiyor. Önceden yalnızca bir simge dönüyordu ve yeni başlamış bir raporu bitmek üzere olandan ayırt etmenin yolu yoktu.",
  "Biten bir rapor artık galeride kendiliğinden beliriyor. Sıraya birkaç tane koyduğunuzda, sonuncusu dışında hepsi bölümden çıkıp geri dönene kadar dışarıda kalıyordu. Ayrıca oluşturulan ama kaydedilemeyen bir rapor artık bunu söylüyor, iz bırakmadan kaybolmuyor.",
  "Bir rapor oluşturmak artık pencereyi dondurmuyor. Nodus her rapor için bütün külliyatı birkaç kez tarıyor ve bu aramaların her biri sürdüğü müddetçe uygulamayı durduruyordu. Artık parça parça ilerliyorlar ve aralarında denetimi geri veriyorlar, böylece rapor yazılırken çalışmaya devam edebilirsiniz.",
];

const RELEASE_3_2_1_TR: string[] = [
  "Telefonda veya başka bir bilgisayarda yazılan bir Deep Research raporu artık kasaya ulaşıyor. Sunucu yalnızca 64 KB boyutundaki değişiklikleri kabul ediyordu ve on beş sayfalık bir rapor bunun neredeyse üç katı yer kaplıyor, bu yüzden her seferinde geri çevriliyordu. Sınır değişiklik başına 256 KB'ye çıkıyor ve sunucuyu yöneten kişi bunu ayarlayabilir.",
  "Sunucunun kabul edemediği bir değişiklik artık nedenini açıklıyor. Önceden yalnızca çok büyük olduğunu söylüyor, ne kadar yer kapladığını da en fazla ne kadar olabileceğini de belirtmiyordu. Ayrıca tek bir gönderime sığmayan bir değişiklik kuyruğu sonsuza kadar takılı kalıyordu. Artık boşalana kadar daha küçük gönderimlere bölünüyor.",
];

const RELEASE_3_2_2_TR: string[] = [
  "Zaten çözülmüş bir eşitleme hatası artık gösterilmiyor. Kasa paneli, başarıyla tamamlanmış bir yayımın hemen yanında, sunucu hatasını oturumun geri kalanı boyunca göstermeye devam edebiliyordu. Uyarı artık eşitleme yeniden çalışır çalışmaz kayboluyor.",
];

const RELEASE_3_2_3_TR: string[] = [
  "Telefondaki arama, aradığınız şey bir temada, bir karakterde ya da bir sahnede geçtiğinde artık başarısız olmuyor. Bu kartlardan yalnızca birinin eşleşmesi, uygulamanın yanıtı okuyamamasına ve hiçbir sonuç göstermemesine yetiyordu. Artık her sonuç kimliğiyle geliyor ve liste eksiksiz açılıyor.",
  "Bir Deep Research raporu artık okundu olarak işaretlenebiliyor, hem masaüstünde hem telefonda. Galeri bunu bir bakışta söylüyor, kapağın üzerindeki bir rozetle ve daha hafif bir başlıkla. Böylece hangisinin beklediğini anlamak için yirmi raporu açmak gerekmiyor.",
  "Telefonda, bir rapordaki pasajı seçip okuma yer imi olarak saklayabilirsiniz. Her rapor için yalnızca bir tane var, metnin kendisinde işaretli duruyor ve raporu yeniden açtığınızda tam oraya geliyorsunuz. İşaretli pasaja dokunmak onu kaldırmayı öneriyor.",
  "Telefondaki her eser artık onu iPhone ve iPad için Zotero'da açan bir düğme taşıyor. Zotero anahtarı kayıttaki ölü bir satır olmaktan çıkıp diğer uygulamadaki PDF'e, notlara ve işaretlemelere dönüş yolu oluyor.",
];

const RELEASE_3_2_7_TR: string[] = [
  "Deep Research altı renkli vurgulara, kenar yorumlarına ve açık bırakılabilen bir vurgulayıcıya kavuşuyor. Yer imleri de kenara taşınıyor. Her şey kasada saklanıp Nodus Server üzerinden masaüstü ile mobil arasında eşitleniyor, telefon siz not alırken bağlantısını kaybetse bile.",
  "Bir rapora geri dönmek artık daha kolay. Kitaplık okunan raporları bekleyenlerden ayırabiliyor ve rozetleri açık ya da koyu modda aynı ölçüde okunaklı kalıyor. Yer imi çubuktan tam pasaja götürüyor ve kenardaki simgesinden kaldırılabiliyor. Vurgular tek tıklamayla siliniyor, yorumlar ise düzenlenebiliyor ya da onayla silinebiliyor.",
  "Grafik artık derlemin okunabilir bir atlası olarak açılıyor. Önce temalardan oluşan bir takımyıldız gösteriyor, birine girince en bağlantılı fikirlerini açıyor ve çelişkiler, okuma, bekleyenler ile yazar görünümleri sınırlı sahneler sunuyor. Büyük derlemler bir düğüme dönüşmek yerine katman katman yükleniyor.",
  "Sürmekte olan yanıtlar artık boş bir ileti gibi görünmüyor. Nodi ile Araştırma Asistanı düşünürken aynı hareketli üç nokta göstergesini kullanıyor ve gösterge hem ana pencereye hem de yüzen pencereye uyum sağlıyor.",
];

const RELEASE_3_2_6_TR: string[] = [
  "Akıl yürütme düzeyi artık her görevin kendisine ait. Önceden Daldırma'da yükseltmek onu Deep Research'te ve o modeli kullanan diğer bütün görevlerde de yükseltiyordu. Artık her görev kendi düzeyini saklıyor, Sağlayıcılar'da ise modelin varsayılanını belirlemeye devam ediyorsunuz.",
  "Bu düzey artık taramalarda da geçerli. Çıkarım, özetler ve birleştirme onu tamamen yok sayıyor ve seçici ne derse desin hep en ucuz düzeyde çalışıyordu. Hiçbirini seçmezseniz akıl yürütmesiz ve tam olarak eskisi kadar hızlı çalışmaya devam ederler.",
  "Fikirler artık her girişinizde kasayı yeniden sorguluyor. Siz başka bir bölümdeyken bir tarama biterse geri döndüğünüzde eski sayı uzun süre ekranda kalabiliyordu. İlk yükleme artık her zaman güncel fikirleri ve doğru toplamı getiriyor.",
  "Bildirimleri temizlemek Nodi'den ve başlıktan artık aynı şekilde çalışıyor. Onaydan sonra son etkinlikleri kaldırıyor ve görünür duyuruları kapatıyor, gelecekteki duyurular ise gelmeye devam edebiliyor. Yüzen penceredeki alıntı önizlemeleri de artık Yükleniyor durumunda takılı kalmıyor.",
  "Nodi artık geçerli görünümdeki Deep Research raporlarını ve Daldırmaları eksiksiz okuyabiliyor. Bir pasaj seçildiğinde onu kopyalamak, kalıcı yer imi bırakmak veya bu sözler alıntılanmış halde Nodi'ye sormak için bir çubuk açılıyor. Nodus içinde ve yüzen pencerede çalışıyor.",
  "Yazarlar, kartların ve sentez matrisinin yanında Kaydedilenler görünümüne kavuşuyor. Birini kartından veya dosyasından kaydedebilir ve kasayı yeniden taradıktan sonra da orada bulabilirsiniz. Arama, süzgeçler, dışa aktarma ve grafik gezintisi bu seçimin içinde kullanılmaya devam ediyor.",
  "Yenilikler ve güncelleme penceresi kendini gösterdikten sonra kaynak tüketmeyi bırakıyor. Dekoratif animasyonlar duruyor, indirme ilerlemesi makul bir hızda güncelleniyor ve güncelleme penceresi kapatılınca kaldırılıyor. Eski mobil galeri de sonraki sürümlerde yeniden görünmüyor.",
  "MCP ile bağlı asistanlar, istemci eski bir kataloğu korusa ve kasa türü değişse bile etkin kasanın okunabilir bütün katmanlarını sorgulayabiliyor. Kaydedilmiş Deep Research raporlarını listeleyip her birinin tam içeriğini de açabiliyorlar. Büyük arşivler yanıt sınırına çarpmadan sayfa sayfa geziliyor.",
];

const RELEASE_3_2_5_TR: string[] = [
  "Taramalar büyük derlemlerde yeniden yeni fikirler oluşturuyor. 9999 fikri aştıktan sonra Nodus bir sonrakini numaralandıramıyor ve her eserin derin analizi, tüm yapay zekâ işi harcandıktan sonra tam sonda başarısız oluyordu. Haftalardır büyümeyen bir derlem yeniden büyüyor.",
  "Tarama kuyruğu artık bir şeyin neden başarısız olduğunu söylüyor. Önceden yalnızca «Başarısız» yazıyor, gerekçe ise kimsenin bakmayacağı geliştirici konsolunda kalıyordu. Başarısız bir eserin durumu artık mesajı üzerinde taşıyor, çubuktan hiç çıkmadan.",
  "Akıl yürütme düzeyi, modelin seçildiği yerde seçiliyor. Ayarlar › Modeller içinde Codex modeli çalıştıran her görev düzeyini yanında taşıyor, Düşük'ten Azami'ye. Daha az akıl yürütme daha erken yanıt verir ve uzun bir taramada bu fark saatlerle ölçülür.",
  "Bu düzey göreve değil modele aittir. Modeller'de ya da Sağlayıcılar'da seçmek aynı seçimdir ve o modeli çalıştıran her görev aynı değeri okur. Varsayılan'da bırakılırsa, Codex önerisini değiştirse bile modelin kendi önerisini izlemeye devam eder.",
];

const RELEASE_3_2_4_TR: string[] = [
  "Bildirimlerin artık başlıkta kendi düğmesi var, Ayarlar'ın hemen öncesinde. Nodi'nin gösterdiği aynı iki listeyi açıyor: Nodus'un yayımladığı duyurular ve uygulamanın neler yaptığı. Maskot kapalıyken de çalışıyor, ki bunlara ulaşmanın hiçbir yolunun olmadığı durum tam da buydu.",
  "Nodus artık bir sürümle diğeri arasında size bir şey söyleyebiliyor: bir anket, bilinen bir sorun, önemli bir değişiklik. Her duyuru kendi dilinizde geliyor, bir bağlantı taşıyabiliyor ve siz okuyana kadar tek tek okunmamış kalıyor. Ayarlar'dan kapatılabiliyor ve kapatıldığında Nodus onu istemeyi bırakıyor.",
  "Başlıkta daha az simge kalıyor. Kasalar, Koleksiyonlar ve Yol haritası sağ şeritten çıkıyor. Etkin kasa ortadaki rozetten açılıyor ve bu rozet artık her pencere genişliğinde görünüyor. Koleksiyonlar komut paletinde yaşıyor, yol haritası ise Ayarlar içindeki Nodus Hakkında bölümünde.",
  "Gelen kutusu yalnızca başka bir cihazdan bir şey geldiğinde görünüyor. Bağlı kasası olmayan bir bilgisayarda, hiç boş kalmayan bir simgenin yanında sürekli boş duran bir simgeydi. Yenileme düğmesi de Zotero ile eşitlenmeyen birincil kaynak kasalarında artık gösterilmiyor.",
  "Nodus artık uygulamanın dışında nerede bulunacağını da söylüyor. Yenilikler penceresi ve Ayarlar içindeki Nodus Hakkında bölümü, her birinin kendi simgesiyle Reddit, YouTube ve X hesaplarına götürüyor. Bağlantılar tarayıcınızda açılır ve uygulama bu ağlara hiçbir şey göndermez.",
  "Nodus telefonda nasıl göründüğünü gösteriyor. Yalnızca bir kez açılan bir galeri, telefon uygulamasının dokuz ekranını geziyor, şimdiden neler yaptığını ve neleri henüz yapmadığını anlatıyor ve onu isteyip istemediğinizi soran kısa bir ankete bağlanıyor. Ekran görüntüleri ve form İngilizce, galerinin kendisi de bunu söylüyor.",
  "Telefonda bir rapor okumak üç noktada değişiyor. Bir pasajı seçip onun hakkında soru sorun: sözcükler o raporun sohbetine alıntı olarak giriyor. Yer imi ve Sor artık seçim menüsünde en başta, Kopyala'dan önce geliyor. Bir kaynak basıldığı anda açılıyor ve yanıt vermeyi bırakmış olan alıntılar yeniden açılıyor.",
  "Nodus'un yerel yapay zekâ motoru, zaten çalışırken artık yanlış adrese yanıt vermiyor. Sunucuyu başlatan istek doğru arayüze ulaşıyordu, onu açık bulanlar ulaşmıyordu ve boş vektörler işte oradan geliyordu, hem de tek bir uyarı olmadan. Artık iki yol da aynı adresi okuyor ve bir test onları birlikte tutuyor.",
  "Simgesi olmadan gelen düğmeler artık simgelerine kavuşuyor. Simge setinde bulunmayan bir ad hiçbir şey çizmez, bu yüzden düğme yerinde duruyor ve tıklanıyordu ama boş bir alan gösteriyordu, oku olan bir Önceki'nin yanındaki Sonraki'de olduğu gibi. Yirmi altı yere dağılmış on iki ad yeniden çiziliyor ve bir test, var olmayan her simgeyi reddediyor.",
  "Akademik bir kasa daha az bölümle açılıyor. Boşluklar, Kapsam içinde bir sekmeye dönüşüyor, çünkü bir boşluk ancak kendi sorunuza neyin eksik olduğuna bakarken anlam taşır. Hipotez ve Okuma yolu başlangıçta gizli geliyor, çünkü yeni eşitlenmiş bir külliyatta gürültüyle yanıt veriyorlardı. İkisi de Ayarlar üzerinden geri gelir.",
];

const RELEASE_5_1_0_TR = [
    "Otomatik mod artık yapay zeka işlerini paralel yürütüyor ve hızını her sağlayıcıya, modele ve kimlik bilgisine göre ayarlıyor. Sertifikalı testlerde dizinleme, alıntıları, sıralamayı veya bütünlük kontrollerini kaybetmeden iki kattan daha hızlı tamamlandı. İşlem çubukları artık toplam süreyi ve öğe başına süreyi gösteriyor. Yükü sınırlamanız gerekirse aynı anda 1 ile 8 görev arasında seçim yapabilirsiniz.",
    "LM Studio, Ollama ve Nodus modellerinin zorlu analizleri tamamlamak için artık yeterli süresi var. Bir bölüm fazla ağırsa Nodus tüm belgeyi bırakmak yerine bölümü parçalayıp devam ediyor. Hatalar nedenlerini arayüz dilinde açıklıyor ve genel seçici ilk kurulum sihirbazına dönmeden model yükleyip kaydetmenizi sağlıyor.",
    "İçe aktarma artık ekler, notlar, koleksiyonlar, bağımsız belgeler ve bibliyografik üst veriler dahil olmak üzere kişisel ve grup kitaplıklarının tamamını tarıyor. Nodus her kopyayı doğruluyor, eksik dosyaları onarıyor ve iptal edilen bir içe aktarmayı kusurlu işi tamamlanmış saymadan sürdürmenizi sağlıyor. Uzun dosya adları işlemi durdurmuyor ve bağlantı hataları çözümü açıklıyor. Kurulum sihirbazı Nodus Library ile Zotero’yu görsel olarak ayırıyor ve doğrudan doğru yerel API’ye bağlanıyor.",
    "Web arayüzü artık gezinme, düzenleme, arama, Deep Research ve farklı kasa türleri desteğinde masaüstü uygulamasına çok daha yakın. Ayarlar, yükleme göstergeleri, yayımlanmamış kitaplıklara erişim ve çevrilmeden görünen çeşitli metinler de düzeltildi. Sunucu kalıpları yeniden doğru biçimde başlıyor ve AMD64 ile ARM64 desteğini koruyor.",
    "Kısa bir rehber, «Bu kasa» ile «Global» arasındaki farkı, koleksiyonların nasıl içe aktarılıp izleneceğini ve işleneceğini, ayrıca Belge Dizini’nin nerede bulunduğunu açıklıyor. Bu dizin artık her eser için isteğe bağlı ve bulunmaması tamamlanma durumunu düşürmüyor. Uygulama başlangıcını kesintiye uğratan belge anlama sorusu da kaldırıldı.",
    "Veritabanı kasalarındaki Deep Research artık akademik moddaki açık kitaplık, oluşturma, kuyruk ve okuma akışını kullanıyor. Otomatik yerel kurulum, birden fazla veritabanıyla çalışma, kalıcı okuma durumu, ek açıklamalar ve dışa aktarmalar içeriyor. Rol seçenekleri ve rapor önizleme düzenlemesi gelişmiş ayarlar olarak kullanılmaya devam ediyor.",
    "Fikirler, Pasajlar ve Eş Anlamlılar artık kendi modellerini seçebiliyor. Eş anlamlı üretimi tüm cümleyi daha iyi anlıyor ve sağlayıcı yanıt biçimini değiştirse bile geçerli alternatifler döndürüyor. Word şeridine Yapay Zeka ile Düzenleme, Eş Anlamlılar ve Sohbet kısayolları eklendi, stil seçici de eklenti açıldığında artık genişletilmiş görünmüyor.",
    "Chrome uzantısının adı artık Nodus Research Connector ve doğrudan proje sitesine bağlantı veriyor. Uygulamayla eşleştirme, iptal seçeneğini ilk sıraya koyan açık ve çevrilmiş bir iletişim kutusu kullanıyor ve artık yerel sistem uyarısına bağlı değil.",
];

export const RELEASE_NOTES_TR: Record<string, string[]> = {
  "5.18.0": RELEASE_5_18_0_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.17.1": RELEASE_5_17_1_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.17.0": RELEASE_5_17_0_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.16.1": RELEASE_5_16_1_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.16.0": RELEASE_5_16_0_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.15.4": RELEASE_5_15_4_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.15.3": RELEASE_5_15_3_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.15.2": RELEASE_5_15_2_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.15.1": RELEASE_5_15_1_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.15.0": RELEASE_5_15_0_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.14.1": RELEASE_5_14_1_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.14.0": RELEASE_5_14_0_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.13.0": RELEASE_5_13_0_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.12.1": RELEASE_5_12_1_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.12.0": RELEASE_5_12_0_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.11.1": RELEASE_5_11_1_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.11.0": RELEASE_5_11_0_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.10.0": RELEASE_5_10_0_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.9.1": RELEASE_5_9_0_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.9.0": RELEASE_5_9_0_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.8.1": RELEASE_5_8_1_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.8.0": RELEASE_5_8_0_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.7.4": RELEASE_5_7_4_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.7.3": RELEASE_5_7_3_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.7.2": RELEASE_5_7_2_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.7.1": RELEASE_5_7_0_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.7.0": RELEASE_5_7_0_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.6.0": RELEASE_5_6_0_HIGHLIGHTS.map(highlight => highlight['tr']),
  "5.5.0": RELEASE_5_5_0_HIGHLIGHTS.map(highlight => highlight.tr),
  "5.4.5": RELEASE_5_4_5_HIGHLIGHTS.map(highlight => highlight.tr),
  "5.4.4": RELEASE_5_4_4_HIGHLIGHTS.map(highlight => highlight.tr),
  "5.4.3": RELEASE_5_4_3_HIGHLIGHTS.map(highlight => highlight.tr),
  "5.4.2": RELEASE_5_4_2_HIGHLIGHTS.map(highlight => highlight.tr),
  "5.4.0": [
    ...RELEASE_5_4_0_ADDITIONS.map(highlight => highlight.tr),
    "Chemistry Studio, Legalize ve AlphaGenome artık kendiniz kurduğunuz resmi paketler. Skills içinde doğrulanmış yayıncısı, izinleri, boyutu ve çalıştığı platformlarla görünür. İstediğiniz zaman kurabilir, güncelleyebilir, önceki sürüme dönebilir veya kaldırabilirsiniz. Yaptıkları iş değişmedi.",
    "Güncellediğinizde yapılandırmanız kendiliğinden taşınır. Chemistry Studio açıksa, kayıtlı bir AlphaGenome anahtarınız varsa ya da kendi yazdığınız bir skill bu capability'lerden birine ihtiyaç duyuyorsa, Nodus ilgili paketi kurar ve skill'i listedeki yeri, etkin olduğu yüzeyler ve düzenlediğiniz yönergelerle birlikte devralır. Paketler güncellemenin içinde geldiği için bağlantı olmadan da çalışır.",
    "Molekül çizmiyorsanız Nodus daha az yer kaplar. Kimya motorları, TeX derleyicisi ve bu üç alanın diğer bağımlılıkları artık uygulamayla birlikte değil, yalnızca onlara ihtiyaç duyan paketin içinde taşınır. Temiz bir kurulum, siz istemedikçe üçünden hiçbirini indirmez ve yüklemez.",
    "Her paket kendi kartında yapılandırılır. AlphaGenome anahtarı, koşullarının kabulü ve Python çalışma zamanının kurulumu artık Nodus ayarlarına dağılmak yerine paketin içinde yaşar. Anahtarınız sistemin kimlik bilgisi deposunda saklanır ve yorumlayıcıya standart girdisi üzerinden ulaşır. Komut satırında ya da günlükte hiçbir zaman görünmez.",
    "Bir paket yalnızca NodusResearch tarafından imzalanmış olarak gelir. Nodus indirdiği şeyin imzasını ve tam parmak izini açmadan önce doğrular, kurulu olandan eski bir sürümü reddeder ve aynı numarayla yayımlanmış farklı bir içeriği reddeder. Onayladığınızdan fazlasını isteyen bir güncelleme kendiliğinden uygulanmak yerine incelemenizi bekler.",
    "Sonuçlar konuşmanın yanında saklanır ve modelin ne göreceğine her paket kendi karar verir. Bir AlphaGenome tahmini cihazınızdan hâlâ çıkmaz ve bu kural artık Nodus'un içine yazılmak yerine paketin kendisi tarafından bildirilir. Bir paketi kaldırırsanız sohbetlerinizdeki mevcut sonuçlar korunur ve onu doğrudan mesajdan yeniden kurabilirsiniz.",
    "PDF Presenter'daki klasörler artık etiket, zaten hep öyleydiler. Bir etikete tıkladığınızda yalnızca o etiketi taşıyan sunumlar görünür, tekrar tıkladığınızda hepsi geri gelir. Bir etiketi silmek önce onay ister ve sunumlarını asla beraberinde götürmez. Sunumlar yalnızca etiketsiz kalır. Bu güncellemeden önce düzenlediğiniz raflar bıraktığınız gibi açılır.",
    "Bir sunum artık kitaplıktan çıkabilir. PDF'yi indir, Nodus'un sakladığı kopyayı istediğiniz yere kaydeder. Böylece PowerPoint veya Keynote'tan içe aktardığınız bir sunum, orijinali elinizde olmasa bile PDF olarak sizindir. Rafınızdaki kopya yerinde kalır.",
    "Not içe aktarma ikinci bir TXT dosyası türünü okur. Nodus'un dışa aktardığı biçimin yanı sıra, artık yalnızca notu olan slaytları listeleyen kurtarılmış not dosyalarını da kabul eder. Nodus slayt sayısını dosyanın kendi başlığından okur, böylece 140 slaydın 130'u için not içeren bir dosya artık uyumsuzluk gibi görünmez.",
  ],
  "5.3.1": [
    "Marketplace artık hangi becerilere sahip olduğunuzu biliyor. Nodus ile birlikte gelen beceriler yeniden sunulmak yerine kurulu olarak görünüyor, Tümü / Kurulu / Kullanılabilir süzgeci kitaplığınızı katalog üzerinden gözden geçiriyor ve kurulu her beceri kendi kartından kaldırılabiliyor. Nodus'un zaten içerdiği bir kaydı kurmak, kopya eklemek yerine yapınızla gelen sürümü geri getiriyor ve önceki bir sürümün bıraktığı kopyayı da temizliyor.",
    "Bir eklentinin daha yeni bir Nodus istediğini kurulumdan önce öğreniyorsunuz. İnceleme ekranı yapınızı eklentinin istediği sürümle karşılaştırıyor ve bunu kurulum düğmesinin üzerinde belirtiyor, onay ekranı da aynısını yineliyor. Zaten bekleyen bir eklenti artık gerekçe vermeden kendi açıklamasını göstermek yerine kartında ihtiyaç duyduğu sürümü yazıyor.",
    "Beceriler artık eklenti olarak da gelebiliyor. Eklenti, birkaç beceriyi kendi yalıtılmış araçlarıyla birlikte toplayan sürümlenmiş bir pakettir. Bu araçlar dosyalarınıza, Nodus'a veya ağa erişimi olmayan geçici bir Chromium oturumunda çalışır ve dışarıya yalnızca paketin bildirdiği HTTPS adresleri üzerinden ulaşır. Yapılandırdığınız anahtarları isteğe Nodus ekler ve bunlar eklentinin koduna asla görünmez.",
    "Eklentiler tek parça olarak güncellenir ve her zaman geri alınabilir. Onayladığınızdan fazlasını isteyen bir güncelleme onayınızı bekler, yerel olarak düzenlediğiniz yönergeler sıfırlanabilir bir katman olarak korunur ve önceki sürüm kullanılabilir kalır. Profil klasörüne bırakılan bir eklenti, istediği izinlerle birlikte inceleme için listelenir ve siz onaylamadan içindeki hiçbir şey çalışmaz. Yerel araçların artık yanıt başına on altı çağrılık kendi payı var, ağa çıkan veya anahtarlarınıza dokunan her şeyin dört çağrılık payından ayrı.",
    "Deep Research seçtiğiniz bölüm sayısına uyuyor. Belirlediğiniz üst sınır artık bir taban değil bir tavan, ve plan buna sığacak şekilde sıkıştırılırken hiçbir kanıt atılmıyor. Yeni Bölüm başına yaklaşık uzunluk ayarı Otomatik, 2.500, 5.000, 10.000, 15.000 ve 20.000 kelime ya da kendi belirlediğiniz bir sayı sunuyor. Belirteç değil kelime sayıyor, kota değil yayın yönergesi niteliğinde ve raporla birlikte saklanıyor, böylece bir istemi yeniden kullandığınızda geri geliyor.",
    "Asistanın külliyat bağlamı seçicisi tıkladığınız yerde açılıyor. Sentez ve diğer kipler artık konuşmanın üzerini kapatan bir pencere yerine kendi düğmesine tutturulmuş bir balonda görünüyor. Balon Esc ile veya dışına tıklayınca kapanıyor ve altta yer kalmadığında düğmenin üstüne geçiyor.",
    "İtalyanca, bir raporun dilinin seçildiği her yerde sunuluyor. Yazma Atölyesi'ndeki seçici seçeneklerini elle yazıyordu ve desteklenen sekiz dilden yalnızca yedisini listeliyordu. Tüm oluşturucular artık aynı ortak listeyi kullanıyor, böylece birinde bir dilin eksik kalması mümkün değil.",
    "Görünen üç ayrıntıyı da düzelttik. Stellar grafiği çizilirken oradan ayrılmak artık hataya yol açmıyor. Nodi'nin beceriler paneli her anahtarın rayını görünür tutuyor ve kaydırma çubukları açık ve koyu temayı izliyor. Tam olarak doğrulanamayan bir kimya çizimi de atılmak yerine artık etiketleriyle gösteriliyor."
  ],
  "5.3.0": [
    "Skills Marketplace kullanıma açıldı. Skills bölümünden resmî kataloğu keşfedebilir, her paketi kurmadan önce içeriğini ve yeteneklerini inceleyebilir ve başka herkese açık GitHub depoları ekleyebilirsiniz. Bir kataloğu güncellemek kurulu olanları değiştirmez, bir kaynağı kaldırmak da o kaynaktan gelen becerileri silmez.",
    "Beceriler artık hesaplama, dönüştürme ve üretme işlemleri için JavaScript araçları içerebilir. Bu araçlar dosyalarınıza, kimlik bilgilerinize, ağa veya Nodus verilerine erişemeyen yalıtılmış bir ortamda çalışır. Tam paketleri içe ve dışa aktarabilirsiniz. Asistan ile Nodi ise ayrı etkinleştirme ayarlarını korur.",
    "AlphaGenome, ticari olmayan araştırmalar için isteğe bağlı bir beceri olarak geliyor. Kendi anahtarınızı ekleyip resmî istemciyi kurduktan sonra Nodus sohbetlerinden GRCh38 varyantları için düzenleyici tahminler isteyebilirsiniz. Sonuçlar ve grafikler yalnızca bu bilgisayarda saklanır, dışa aktarımlar ise atıf ve kullanım koşullarını korur.",
    "Legalize, incelenmiş 32 ulusal ve Avrupa Birliği deposundaki mevzuata herhangi bir sohbetten ulaşmanızı sağlar. Ülkeyi, yasayı veya kimliğini ve gerekirse maddeyi belirtin. Nodus gerçek metni resmî kaynağı, revizyonu ve atıflarıyla getirir. Git kurulumu, hesap veya API anahtarı gerekmez.",
    "Görünen üç ayrıntıyı da iyileştirdik. Geçici içe aktarımlar, dosyalar güvenli biçimde kaydedilirken artık Windows'ta başarısız olmuyor. Grafiğin Bağlam denetimi etkinleştirildiğinde yerinde kalıyor. PDF Presenter eğitimi de artık onu açıkça bir sunum olarak tanıtan bir simge ve renk geçişi kullanıyor."
  ],
  "5.2.2": [
    "Chemistry Studio sohbete geliyor. SMILES verilerinden molekül yapıları, Lewis diyagramları ve ChemFig çizimleri oluşturun, sonuçları büyütün ve indirin. Arayüz çevrilmiştir ve becerileriniz için özelleştirdiğiniz talimatlar korunur.",
    "Kimyasal çizimler açık kontroller kazanıyor. Nodus molekül kimliğini doğrular ve Fischer, Haworth ve Newman projeksiyonları ile SN2, E2, aldol, Diels–Alder ve amit rezonansı için sınırlı kuralları destekler. Kanıtları ve kontrol edilmiş ChemFig çıktısını indirin. Bir öneri doğrulanamıyorsa Nodus çizim uydurmak yerine bunu belirtir.",
    "Tam ve dengelenmiş tepkime şemaları belirtilen türleri, karşı iyonları ve katsayıları korur. Yardımcı maddeler ayrı gösterilir. Nodus elementleri, izotopları, hidrojenleri ve yükü kontrol eder ve tam ChemFig çıktısını derler. Dengeli bir şema, mekanizmanın doğrulandığı veya tepkimenin gerçekleşebileceği anlamına gelmez. Birden fazla çizimin görüntülenmesi de daha kararlıdır.",
    "Yapay zekâ yanıtlarında daha az hata. İstekler Claude 4.7 ve sonrası, GPT-5, GPT-6 ve o serisi dahil her modelin kabul ettiği parametrelere uyarlanır. Düzeltme hem tam hem de akış halinde gösterilen yanıtları kapsar ve eski modellerle uyumluluğu korur.",
    "Grafik kalıcı bir tema haritasıyla açılır. Bir temaya girip derinliği ve fikir başına görünen ilişkileri ayarlayın veya başka sekmelerde bağımsız keşifler açın. Haritaya fikir ekleyip çıkarın ve gezinirken her keşfin durumunu koruyun. Yakınlaştırma, etiketler, seçim ve kontroller daha anlaşılırdır ve açık ve koyu modda kasanızın renklerini kullanır.",
    "Grafiğinizi derlemin içinde görün. Tema haritasında ve keşiflerde yoğunluğu ayarlanabilir bir bağlam arka planı açın. Dış bağlantılar öne çıkar ve arka plandaki bir fikre tıklamak onu çalışmanıza ekler. Bağlam, oynatmayı veya çalışma sayılarını değiştirmez. Derlem toplamı, örtüşen temalarda bile fikirleri bir kez sayar. Nodus Server üzerinde yayımlanan grafikler de bu iyileştirmeleri alır.",
    "Büyük kütüphanelerde daha hızlı arama. Belge profili sorguları her eseri kimliğiyle bulur ve tüm profillerin tekrar tekrar taranmasını önler. Sonuçlar aynı kalırken kütüphane büyüdükçe performans iyileşir.",
    "Yeni PDF Presenter eğitimi aracı keşfetmenize yardımcı olur. Özellikler bölümünde, web sitesinde ve wikide başlık ve açıklaması on iki dilde sunulur. Sürüm notlarından sonra videoyu otomatik oynatmadan gösteren bir duyuru açılır. Kapattığınızda görüldü olarak işaretlenir ve sonraki açılışlarda yeniden görünmez."
],
  "5.2.0": [
    "Yeni fikir grafiği Stellar ile tanışın. Bir fikir arayın ve bağlantılarını adım adım veya otomatik oynatmayla keşfedin. Grafikte ilerlerken ileri ve geri gidebilir, her ilişkinin kaynaklarını ve kanıtlarını inceleyebilirsiniz. Külliyatta, eserlerde, Çalışma’da, Daldırma’de ve yayımlanmış Nodus Server alanlarında kullanılabilir.",
    "Aynı anda birden fazla grafik açın. Her sekme oturum boyunca kendi fikirlerini, konumlarını, keşif geçmişini ve kanıt panelini korur. Aramadan fikir ekleyin, fikirleri tuvalden kaldırın veya öncekinin yerine geçmeden başka bir keşif açın. Tam ekranda da çalışabilirsiniz.",
    "Görsel bir argüman haritası. Merkezî fikri ve dallarını genişletilebilir kartlarla keşfedin, ilişki türlerini filtreleyin ve kanıtlarını açın. Otomatik yakınlaştırma seçili argümanı yaklaştırır. Dalları kapatmadan önceki görünüme dönebilirsiniz. Ana hat görünümü de kullanılabilir olmaya devam eder.",
    "Deep Research ve Daldırma’de sekmeler. Birden fazla raporu veya oturumu açık tutun ve galeriye doğrudan erişim sunan sekme çubuğundan aralarında geçiş yapın. Deep Research, raporlar arasında geçiş yaparken her rapordaki okuma konumunuzu da hatırlar.",
    "Fikirleri ve kanıtları okumak daha kolay. Bağlantılar ve özetler daha az iç içe kutuyla, daha sade biçimde sunulur. Bir eserin fikirler penceresi artık opak bir arka plan kullanır. Böylece arkadaki içerik okumayı engellemez.",
    "Sözlük tamamlandığında doğru durumu gösterir. Bir tanım tamamlanınca üretim göstergesinin yerini girdinin gerçek durumu alır. Etkin girdiler artık oturumun geri kalanında “Oluşturuldu” olarak görünmez.",
    "Yenilenen ana sayfa. Ana sayfa kartları daha anlaşılır bir sunuma sahiptir ve kullanılabilir alana uyum sağlar. Açık ve koyu temalarda kontrast iyileştirilmiştir. Bölümleri ve durumları ayırt etmek için her kasanın renkleri korunur.",
    "Tüm etkinlikler üst çubukta. İşlem kuyruğu ve ilerleme göstergeleri açılır bir panelde bir araya gelir. Etkin ve bekleyen görevleri tek bir yerden inceleyip ilerlemelerini takip edin. Böylece çalışmak için daha fazla alan kalır.",
    "Güncellemeleri ne zaman kuracağınıza siz karar verin. Nodus yeni sürümü arka planda indirir ve “Yükle ve yeniden başlat” ile “Daha sonra” arasında seçim yapmanızı sağlar. İndirme artık otomatik yeniden başlatmaya yol açmaz. Kurulum öncesi yedekleme kontrolü korunur.",
    "Ayarlar kaldığınız yeri hatırlar. Ayarlar’ı yeniden açtığınızda en son görüntülediğiniz sekmeye dönersiniz. Belirli bir bölüme giden kısayollar sizi yine doğrudan hedeflerine götürür.",
    "Daha düzenli kaynak gösterimleri. Bağlantılı kaynak gösterimleri ve parantezleri satır kaydırıldığında birlikte kalır. Böylece raporlarda ve sohbet yanıtlarında tek başına kalan noktalama işaretleri oluşmaz.",
    "Sohbetlerinizi kişiselleştiren skills. Çalışmak, yazmak, fikir geliştirmek, seçenekleri karşılaştırmak veya bir argümanı incelemek için yeniden kullanılabilir talimatları etkinleştirin. Kendi skills öğelerinizi oluşturabilir, Markdown veya JSON dosyalarını içe aktarabilir ve hazır olanları düzenleyebilirsiniz. Sohbetler yapılandırmayı paylaşır. Nodi kendi seçimini korur.",
    "Doğrudan sohbette diyagramlar ve görseller. SVG Studio vektör diyagramları oluşturur. Image Atelier, Ayarlar’da yapılandırılan sağlayıcı ve modelle görseller üretir. Sonuçları büyütebilir, kopyalayabilir ve indirebilir, SVG kodunu veya görsel üretiminde kullanılan talimatları inceleyebilirsiniz. Her iki skill de başlangıçta etkindir.",
    "Model seçmek daha kolay. Model seçiciler uygulamanın temasına uyan, arama yapılabilen menüler kullanır. Arama, adın farklı yazılış biçimlerini kabul eder ve açılır menüler kullanılabilir alana uyum sağlar.",
    "Sevdiğiniz araçlar elinizin altında. Her karttaki raptiyeyi kullanarak Toolkit araçlarını kenar çubuğuna sabitleyin. En çok kullandıklarınızı doğrudan açın ve kısayollarını istediğiniz zaman kaldırın.",
  ],
  "5.1.7": [
    "Sözlük tanımı oluşturmak artık bir hata gibi görünmüyor. Durum satırı, tanım sorunsuz yazılırken işlemin tamamlanamadığını duyuruyordu. Artık gerçek ilerlemeyi dilinizde gösteriyor: kuyrukta, derlem inceleniyor ve tanım oluşturuluyor.",
  ],
  "5.1.6": [
    "İlerleme çubukları artık dilinizi konuşuyor. Dizin oluşturma, embedding, pasaj, kuyruk ve Zotero içe aktarma satırları sekiz dilde çevrilmiş görünüyor. Her şey yolundayken hatalı hata uyarıları artık görünmüyor ve kitaplık ile eser adlarınız aynen korunuyor.",
    "Ana işlem hataları artık dilinize çevrilmiş olarak geliyor. Eskiden İspanyolca veya genel bir uyarı olarak görünen binden fazla ileti artık gerçek nedenini açıklıyor. Bağlantı testi bunu açıkça gösteriyor. Ollama yanıt vermezse adresini, HTTP kodunu ve çalışıp çalışmadığı sorusunu göreceksiniz.",
    "Ayarlar, OpenAI API ile uyumlu özel bir sağlayıcı kazanıyor. Nodus yola hiçbir şey eklemeden sunucunuzun tam adresini yazın ve diğer sağlayıcıları ya da kendi proxinizi bağlayın. Modellerinizi elle yazabilir, sunucunun yayımladıklarını keşfedebilir ve kullanmadan önce bağlantıyı test edebilirsiniz. Anahtar isteğe bağlıdır ve diğer kimlik bilgileri gibi saklanır.",
  ],
  "5.1.4": [
    "Nodus’un yapay zekâya gönderdiği yönergeler artık sekiz arayüz dilinin tamamında özgün olarak yazılıyor. Daha önce neredeyse tümü İspanyolca hazırlanıyor ve modelden yalnızca başka bir dilde yanıt vermesi isteniyordu, bu da yanıtın kalitesinde ve seçilen terimlerde kendini gösteriyordu. Artık her görevin kendi dilinizde bir yönerge sözleşmesi var: derlem analizinden Deep Research’e, Öğretmen’e, Yazma Atölyesi’ne, Sözlük’e ve Nodi’ye kadar. Protokol anahtarları, tanımlayıcılar ve alıntı kuralları olduğu gibi korunuyor.",
    "Uygulamanın arayüz dışında ürettiği metinler artık İspanyolca çıkmıyor. Word eklentisinin uyarıları, web sunucusunun iletileri, sistemin yerel iletişim kutuları ve Nodi belgeleri artık seçtiğiniz dili izliyor. Nodus’u Türkçe kullanıp İspanyolca uyarılar görüyorduysanız bu sona erdi.",
    "Yerel modeller zorlu analizleri tamamlıyor. Nodus artık bağlam penceresini çıktı bütçesinden ayırıyor ve bu bütçeyi sabit bir üst sınır uygulamak yerine her görev için ayrı hesaplıyor. Eskiden bu sabit sınır yanıtı ortasından kesiyordu. Yığınlar kendiliğinden uyarlanıyor, her yanıtın eksiksiz olup olmadığı denetleniyor ve eksikse iş daha küçük bir planla yeniden deneniyor. Ayarlar’a otomatik kipli bir bağlam penceresi denetimi ile son yerel isteğin kartı ekleniyor, böylece gerçekte ne gönderildiğini görebiliyorsunuz.",
    "Bir eserin analizini yenilemek artık sizi elinizde hiçbir şey kalmadan bırakamıyor. Yenileme başarısız olursa ya da onu iptal ederseniz önceki analiz olduğu gibi ve görünür kalıyor. Başarıyla biterse fikirler, vektörler, ilişkiler, çizge ve profil eski analizden hiçbir kalıntı bırakmadan değiştiriliyor. Kuyruk da artık durumu değişmiş eserlerde “Beklemede” ya da “Analiz ediliyor” göstermiyor.",
    "Belge profili artık hipotezleri ve bulguları kendi provenans ve kapsam kurallarıyla birer alan olarak tanıyor. Fikirlerin birleştirilmesi de artık vektörler arasındaki benzerlik eşiğine göre kararlaştırılmıyor: model her seferinde iki fikrin aynı mı, bir varyant mı yoksa yeni bir şey mi olduğunu gerekçelendirmek zorunda ve seçilen fikir kendisine sunulan adaylar arasında değilse Nodus birleştirmeyi reddediyor.",
    "Akademik kasanın tanıtım turu baştan yazıldı. Artık var olmayan düğmeleri gösteren eski on dört adımın yerini tek bir güzergâhı izleyen dokuz sakin adım alıyor: Kitaplık, Fikirler ve Çizge. Global ile Bu kasa arasındaki farkı, başlangıçta neden tek bir kaynağı analiz etmenin daha iyi olduğunu, bir fikrin arkasındaki kanıtın nasıl doğrulanacağını ve çizgenin dolmasının neden zaman aldığını anlatıyor. Sekiz dilin tamamında eksiksiz.",
    "Kitaplık, Zotero tarihlerini sıralanabilir sütunlar olarak ekliyor. Eklenme, değiştirilme ve erişim tarihine göre sıralayabilirsiniz, bu değerleri hiç saklamamış eski kayıtlar da eskisi gibi çalışmayı sürdürüyor.",
    "Zotero eklentisi artık bellek biriktirmiyor. Yerel gömme motoru beş dakikalık hareketsizlikten sonra, ayrıca eklenti kapatıldığında veya son istek iptal edildiğinde kapanıyor. Eski kanıt dizinleri metinler, vektörler, OCR ve alıntılar kaybolmadan ilk okumada sıkıştırılıyor. İncelenen profilde dizin yaklaşık 168 MB’tan yaklaşık 13 MB’a indi.",
  ],
  "5.1.3": [
    "macOS için Nodus artık Developer ID imzası ve Apple noter onayıyla dağıtılıyor. Hardened Runtime uygulamayı koruyor, Gatekeeper ise uygulamayı açmadan önce imzayı ve bileti doğruluyor. Paketteki tüm yardımcılar, frameworkler, yerel modüller ve yürütülebilir dosyalar yalnızca ihtiyaç duydukları izinlerle imzalanıyor.",
    "Sözlük artık tek bir kaynağın seçime hakim olmasına izin vermek yerine kanıtları farklı eserler ve yazarlar arasında dağıtıyor. Anlamsal ve sözcüksel aramayı birleştiriyor, fikirlerin, alıntıların ve ilişkilerin kaynağını belirtiyor ve bir tanım yeterli sayıda kaynak veya yazarı kapsamıyorsa uyarıyor.",
  ],
  "5.1.2": [
    ...RELEASE_5_1_0_TR,
    "Başlıktaki Güncelle düğmesi artık yalnızca izlediğiniz Zotero koleksiyonlarının kataloğunu yeniliyor. Yeni öğeler analiz başlatılmadan veya kuyruğa eklenmeden Kitaplıkta görünüyor. Bu sürüm ayrıca Zotero 10’un döndürdüğü sıfır öğe sürümünü düzeltiyor. Bu değer daha önce tüm kitaplığı bir anda değişmiş gibi gösterebiliyordu.",
    "Word için Nodus Copilot, ifadeler ve tam cümlelerle de çalışabilmek için Eş Anlamlılar özelliğini Alternatifler olarak değiştiriyor. Sekme siz Oluştur düğmesine basana kadar bekliyor ve seçtiğiniz modeli kullanıyor. Fikirler, Pasajlar, Yapay Zeka ile Düzenleme, Alternatifler ve Sohbet artık aranabilen ve klavyeyle kullanılabilen ortak bir model seçiciye sahip.",
    "Yerel modeller artık bağlam sınırları içindeki uzun pasajların embeddinglerini 512 token üzerinde hata vermeden oluşturabiliyor. Tamamlanmış özetler, isteğe bağlı sonraki bir görev başarısız olsa bile kullanılabilir kalıyor. Özetin kendisi başarısız olduğunda Nodus nedeni kaydedip gösteriyor, böylece sorunu düzeltip yeniden deneyebiliyorsunuz.",
    "İtalik, üst simge, alt simge veya başka zengin biçimlendirme içeren Zotero başlıkları artık Kitaplıkta, aramada ve ilerleme iletilerinde temiz metin olarak görünüyor. Nodus gerçek değişiklikleri denetlerken özgün işaretlemeyi koruyor, böylece biçimlendirilmiş bir başlık eşitlemeyi artık kararsız hâle getirmiyor.",
    "İlk kasa ve Ayarlar artık ana parola için aynı kuralı açıklıyor. Parola en az sekiz karakter içermeli ve zorunlu sayı ya da simge olmadan uzun bir parola ifadesi olabilir. Doğrulama kısa veya eşleşmeyen onayı hemen gösteriyor ve korumalı kopya oluşturulurken de aynı kural uygulanıyor.",
  ],
  "5.1.1": [
    ...RELEASE_5_1_0_TR,
    "Başlıktaki Güncelle düğmesi artık yalnızca izlediğiniz Zotero koleksiyonlarının kataloğunu yeniliyor. Yeni öğeler analiz başlatılmadan veya kuyruğa eklenmeden Kitaplıkta görünüyor. Bu sürüm ayrıca Zotero 10’un döndürdüğü sıfır öğe sürümünü düzeltiyor. Bu değer daha önce tüm kitaplığı bir anda değişmiş gibi gösterebiliyordu.",
  ],
  "5.1.0": RELEASE_5_1_0_TR,
  "5.0.6": [
    "Nodus Copilot Eş Anlamlılar ve Sohbet özelliklerini kazanıyor. Eş Anlamlılar, seçiminizin çevresindeki cümlenin tamamını okuyor, bağlama uygun beş alternatif öneriyor ve yalnızca seçtiğiniz terimi değiştiriyor. Sohbet geçerli sayfayı veya belgenin tamamını kullanarak yanıt veriyor, seçili metne öncelik tanıyor ve yanıtları durdurmanıza, yeniden üretmenize, düzenlemenize ve kopyalamanıza izin veriyor. Her belge kendi geçmişini koruyor.",
    "Zotero için Nodus, seçilen tüm eklerin eksiksiz içeriğiyle çalışıyor ve yerel bir dizin üzerinden hem sözcüklere hem de anlama göre kanıt buluyor. Yanıtlar kesin pasajlara, sayfalara ve bölümlere bağlanıyor, daha fazla desteğe ihtiyaç duyan iddiaları belirtiyor ve konuşma yeniden açıldığında incelenebilir bir denetim kaydını koruyor. Ayrıca yakalamalar ve OCR aracılığıyla sayfaları, tabloları, şekilleri ve taranmış belgeleri yorumlayabiliyor, sohbet ise yanıtı üretilirken gösteriyor. Eklentinin kurulumu ve güncellemeleri artık her resmi sürüm paketine entegre ediliyor.",
    "Chrome bağlayıcısı kaydetmeden önce başlığı, yazarları, tarihi, yayını, tanımlayıcıları ve belge türünü inceleyip düzeltmenize izin veriyor. Koleksiyon, etiketler, dosyalar ve sayfanın okunabilir bir kopyasını seçebilir, ayrıca birden çok sonucu tek işlemde içe aktarabilirsiniz. Büyük aktarımlar paneli kapattıktan sonra da sürüyor ve yinelenen yakalamalar Kitaplığı kopyalarla doldurmak yerine tek kayıtta birleştiriliyor.",
    "Nodus Bookmarks, kullanışlı herhangi bir bölgesine tıklandığında açılan daha kompakt kartlara geçiyor. Her yer imi ve klasör onaylı bir silme eylemi kazanıyor. Bir klasör silinirken içeriğinin de kaldırılacağı açıkça belirtiliyor.",
    "Veritabanı kasaları Veri Deep Research özelliğini kazanıyor. Tablolarınız hakkında bir soru sorun, veritabanlarını, görünümleri, rolleri ve derinliği seçin, analizi başlatmadan önce taslağı ve maliyeti inceleyin. Nodus yeniden üretilebilir bir anlık görüntüyü sabitliyor, hipotezleri sınayıp sonuçları hesaplıyor ve her sonucu kanıtına bağlıyor. Rapor sınırlamaları, itirazları ve doğrulanabilir kaynakları gösteriyor, veriler değiştiğinde uyarıyor ve Markdown, PDF veya ZIP olarak dışa aktarılıyor. Hassas değerler varsayılan olarak gizleniyor ve ham anlık görüntü yalnızca açık onaydan sonra ekleniyor.",
    "Compass yazar aramalarını daha doğru tanıyor. Aksan işaretlerini, baş harfleri ve farklı ad sıralarını tolere ediyor, gerçek yazar profillerini sorguluyor ve başlıktaki bir ad geçişini yazarlıkla karıştırmıyor. Sonuçlar istenen kişiyle ne zaman eşleştiklerini açıklıyor ve yeni bir aramaya başlamak için artık tek seferde temizlenebiliyor.",
    "Özel iyileştirme istemleri artık düzenlenebiliyor ve silinebiliyor. Düzenleme sırasında yapılandırılmış model, yaratıcılık, düzey ve uzunluk korunuyor. Silme işleminde Nodus istemin adını gösteriyor, onay istiyor ve onu yazma araç çubuğundan da kaldırıyor. Hazır gelen istemler korunmaya devam ediyor.",
  ],
  "5.0.5": [
    "Word ve LibreOffice için Nodus Copilot'ta genel iyileştirmeler. Panel ürettiği öneriyi saklıyor, seçiminizi kendiliğinden izliyor ve Nodus'un görünümünü benimsiyor.",
  ],
  "5.0.4": [
    "Nodus Server telefondan veya herhangi bir tarayıcıdan çalışmak için uyarlanabilir bir web arayüzü kazanıyor. Uygulama deneyimini yansıtıyor ve paylaşılan çalışma alanlarını yalnızca sahibinin görebildiği konuşmalar, notlar, açıklamalar ve kişisel dosyalarla birlikte açıyor.",
    "Her sunucu hesabı kendi yapay zekâ sağlayıcılarını, modellerini ve kimlik bilgilerini yapılandırabilir. Anahtarlar şifreli saklanır ve tarayıcıya hiçbir zaman geri dönmez, işler ve sonuçlar özel kalır, tercihler ise Desktop ve bağlı kasalarla uyumluluğu bozmadan cihazlar arasında sizi izler.",
    "Sunucu artık bir işlemi kabul etmeden önce her değişiklik, dosya ve iş için sahipliği ve izinleri uygular. Ayrıca oturum açmayı güçlendirir, gizli bilgileri günlüklerden, yayınlardan ve yedeklerden uzak tutar ve Docker kurulumları için doğrulanmış yedekleme ve geri yükleme araçları ekler.",
    "Word Copilot, çalışma alanınızda kayıtlı yazma stilleri için dördüncü bir sekme ekliyor. Bir stil ve model seçin, seçili metni dönüştürün ve özgün parçayı kopyalamadan ya da değiştirmeden önce öneriyi panelde inceleyin.",
    "Dört Word sekmesi daha az yer kaplıyor ve yalnızca etkin olan adını genişletiyor. Kaynaklar kompakt genişliğini koruyor, her yazma isteği kendi sonucunu ayrı tutuyor ve Word metni siz değiştirme eylemini seçene kadar değişmiyor.",
    "Nodus her kasayı taşımadan önce oluşturduğu yalnızca en yeni iki doğrulanmış anlık görüntüyü saklıyor. Temizlik arka planda çalışıyor ve raporları, bilinmeyen dosyaları, eksik çiftleri, yedekleri ve özel kurtarma verilerini olduğu gibi bırakıyor. Böylece eski taşımalar disk alanını sınırsız tüketmiyor.",
    "Web sitesindeki herkese açık indirme sayacı yeniden güncel ve gerektiğinde artık elle yenilenebiliyor. Görünen toplamlar yalnızca zamanlanmış çalışmaya bağlı kalmıyor.",
  ],
  "5.0.3": [
    "Compass artık arama yapmak için kimlik bilgisi istemiyor. Çok daha geniş bir akademik yayın ve açık birincil kaynak kataloğunu doğrudan sorguluyor, her aramayı disipline uyarlıyor ve sonuçları daha güçlü bir sıralamayla birleştiriyor. Yapay zekâ ile yorumlama isteğe bağlı kalıyor ve varsayılan olarak kapalı geliyor.",
    "Compass aramaları ve adayları saklıyor, her sonucu hangi sağlayıcının getirdiğini açıklıyor ve doğrulanmış açık dosyaları basit başvuru sayfalarından ayırıyor. İçe aktarma yinelenenleri denetliyor, üstveriyi tamamlıyor ve mevcut dosyaları ekleyebiliyor. Kuyruk ise hız sınırlarını, kısmi çalışmayı ve atlanan öğeleri bildiriyor.",
    "Deep Research ilk çalıştırmada maliyeti ve riski azaltmak için yeniden varsayılan olarak sürüm 1’i kullanıyor. Daha kapsamlı analiz istediğinizde sürüm 2 kullanılabilir durumda kalıyor. Uygulamadan ve MCP istemcilerinden gelen istekler açıkça seçtiğiniz sürüme her zaman uyuyor.",
    "Sözlük artık sentezlenmiş bir tanımı düşük kaliteli ayıklanmış metinle değiştirmiyor. Kesilmiş, bozuk ya da doğrulanabilir alıntısı olmayan yanıtları yeniden deniyor, önceki sürümü olduğu gibi koruyor ve nedeni ve deneme sayısını gösteriyor. Düşük kaliteli sonuç tanılama için geçmişte kalıyor, ancak hiçbir zaman tanım olarak uygulanmıyor.",
    "Yazma araç çubuğu on üç metin dönüşümünü artık hemen açıklıyor. Her düğme Akademik, Açık, Öz, Düzeltme, Bağdaşıklık, Özet ve diğer seçeneklerin kesin etkisini anlatan yerelleştirilmiş bir ipucu gösteriyor. Ne yapacağını öğrenmek için bir eylemi denemeniz gerekmiyor.",
    "Silme onayları artık kaldırmak üzere olduğunuz kasanın adını hem ilk soruda hem de son onayda gösteriyor. Böylece birbirine benzeyen birkaç kasayı yönetirken bile geri alınamaz bir işlemden önce tam hedefi doğrulayabiliyorsunuz.",
    "Arayüz artık Compass ile Araştırmanın Durumu için ayrı simgeler kullanıyor. Deep Research ve Immersion kartlarındaki eylemler, içerik uzunlukları değişse bile altta hizalı kalıyor. Böylece galeriler tutarlı bir görsel ritmi koruyor.",
    "Genel web sitesi tutarlı arama üstverileri, kanonik bağlantılar, yüksek çözünürlüklü bir sosyal görsel ve tek kaynaktan üretilen bir atıf sayfası kazanıyor. Ayrıca Nodus ile NotebookLM arasında daha açık bir karşılaştırma yayımlıyor ve GitHub’daki herkese açık indirme toplamını güncelliyor.",
  ],
  "5.0.2": [
    "Deep Research, sekme değiştirseniz bile raporları yeniden arayüzden tamamlıyor. Ağır işler pencereyi çizen yoldan çıkarılıyor, geçici hatalar ve biçim hataları onarılıp yeniden deneniyor, kuyruk ise başlığın yanında tek bir animasyon ve her raporun gerçek konumuyla güncellenen numaralar gösteriyor.",
    "Sözlük formları yeniden metin kabul ediyor ve düğmeler yanıt verdiklerini hemen gösteriyor. Yeniden Üret ve Güncelle hizalarını koruyor, eksik model yanıtlarını onarıyor ve sonuç yorumlanamadığında denetimli biçimde yeniden deniyor. Böylece arayüz tekrarlanan hatalarla dolmuyor.",
    "Temiz Markdown görünümünden geçtiğinizde okuyucu PDF’yi yeniden Nodus içinde açıyor. Uygulama dosyayı görüntüleyiciye vermeden önce yerel eki çözüyor ve ekranda boş bir sunucu yanıtı bırakmıyor. Nodus Dışında Aç ise özgün dosyaya doğrudan erişimi koruyor.",
    "Belge dizini artık gerçekten ilerleyen işi gösteriyor. Kampanya ile alttaki şerit aynı sayıları kullanıyor, bölümler ilerlerken her eser yerini koruyor ve Yeniden Dene metnin mi yoksa doğru modelin mi değiştiğini açıklıyor. Pencere ayrıca açık temadaki doğru renklerine kavuşuyor.",
    "Fikirler ve Argüman haritası artık aynı görsel dili paylaşıyor. Tür noktaları iki listede de aynı renkleri kullanıyor, Fikir satırları eksik olan dikey boşluğa kavuşuyor ve başlıklar, açıklamalar ile sütunlar dar bir pencerede bile hizalı kalıyor.",
    "Nodus Compass, açık kaynaklarda akademik literatür keşfetmek için Araçlara geliyor. Aynı anda birden çok katalogda arama yapıyor, kopyaları birleştiriyor, her sonucu neden önerdiğini açıklıyor ve adayları kaydetmenize ya da kopya denetimi ve görünür kaynak bilgisiyle Kitaplığa aktarmanıza izin veriyor.",
  ],
  "5.0.1": [
    "Sözlük artık her tanım için daha açık yönlendirme sunuyor. Bir girdi oluştururken altı yaklaşımdan birini seçebilir, kendi talimatlarınızı ekleyebilir ve Nodus'un kullanacağı kanıtları inceleyebilirsiniz. Ayrılıp geri döndüğünüzde açık girdi, arama ve filtreler korunur, tanım yeniden üretildiğinde geri getirilebilir bir sürüm saklanır.",
    "Aynı anda birden fazla Sözlük girdisi de üretebilirsiniz. Kuyruk, kavramları yapılandırılmış istek sınırına kadar paralel işler, her girdinin ilerlemesini ve sonucunu gösterir ve yalnızca başarısız olanları yeniden denemenize izin verir. İş sürerken Sözlüğü kullanmaya devam edebilirsiniz.",
    "Akademik Kitaplık ve Genel Kitaplık, gezinirken aramayı, filtreleri, konumu ve açık belgeyi daha güvenilir biçimde koruyor. Bağlı ekler ve grup kitaplığı ekleri yeniden gerçek yollarından açılıyor, eylemler eski bir seçime uygulanmıyor ve kaynak alıntıları tam hedeflerini koruyor.",
    "Belge anlama, kesintiye uğramış kampanyaları eski bir durumda takılmadan kurtarıyor ve bekleyen işler onarılırken ya da yeniden denenirken yayımlanmış profilleri görünür tutuyor. Arka plan süreçlerinden gelen durumlar ve hatalar arayüz dilinde gösteriliyor, analiz sırasında değişen kaynaklar güvenle yeniden sıraya alınıyor.",
    "Deep Research artık uygulamadan ve MCP istemcilerinden başlatılan raporlar için tek bir kalıcı kuyruk kullanıyor. Bekleyen veya çalışan rapor onayla kaldırılabiliyor, kuyruk yeniden başlatmadan sonra korunuyor ve takılı kalan eski işleri kurtarıyor. İş bitince taslak, yinelenen veya hayalet raporlar olmadan galeride görünüyor.",
    "Ayarlar'ı açmak, Nodus geçiş öncesi kopyaları incelerken veya otomatik yedekleri temizlerken artık uygulamayı donduramıyor. Dosya ve SQLite kontrolleri pencere sürecinin dışında, açık sınırlarla çalışıyor ve işlem sırasında kasa ya da klasör değiştirirseniz eskiyen sonuçları yok sayıyor.",
    "Ayarlar artık her modelin ve yapay zekâ denetiminin amacını kısa ve tutarlı bir açıklamayla anlatıyor. Yapılandırılmış model olmadan bir yapay zekâ görevi başlatırsanız Nodus açık veya koyu temaya uygun küçük bir uyarı gösterip doğrudan Ayarlar ve Modellere götürüyor. Mesaj sekiz arayüz dilinin tamamında bulunuyor.",
  ],
  "5.0.0": [
    "Akademik kasa artık bir Sözlük içeriyor. Külliyat kanıtlarından kavramlar oluşturabilir, girdileri arayıp süzebilir, tanımları düzenleyebilir, alıntı ve ilişkileri inceleyebilir ve eski sürümleri geri getirebilirsiniz. Nodus yeni kanıtları algılar ve bir girdiyi güncellerken ya da yeniden üretirken önceki sürümü korur.",
    "Nodus artık her belgeyi katmanlar hâlinde anlıyor. Bölümler ve özetler içeren profiller oluşturuyor, analizi tam metne bağlıyor ve yalnızca gerekli kaynakları derinleştiriyor. İndeksleme bir defalık açık izin sonrasında arka planda çalışıyor ve ilerleme kaybolmadan Kitaplık üzerinden duraklatılabiliyor, sürdürülebiliyor, durdurulabiliyor veya yeniden denenebiliyor.",
    "Deep Research v2 tam belgeleri açmadan önce fikirlerden, ilişkilerden ve kanıtlardan başlıyor. Önceden belirlenmiş bir uzunluğun peşinden gitmiyor ve kaynaklarla önermeler yanıtı desteklediğinde bitiriyor. Dengeli denetimler, kesintisiz tek blok çıktı ve yeniden üretilebilir üstveri ekliyor, eski raporlar ise özgün sürümleriyle açılmaya devam ediyor.",
    "Bağlı ekler ve grup kitaplıkları dahil her eser için yerel dosya yeniden temel kaynak oluyor. Alıntılar kanıtı gerçekten içeren eki ve sayfayı açıyor. Kesilmiş metin bölünüp yeniden deneniyor, sıradaki tarama yeniden başlatmadan sonra sürüyor ve bir hata önceki analizi gizlemek yerine koruyor.",
    "Bir sayfa standart medya öğesi göstermediğinde Nodus Browser artık özel oynatıcıları ve web sesini denetleyebiliyor. Duraklat ve Sürdür, belirsiz düğmelere basmadan etkin oynatıcıyı izliyor. Ayrıca analiz izni temasını, Zotero'da taşan eylemleri ve fikir türü işaretlerinin dikey hizasını düzelttik.",
    "iCloud, OneDrive veya başka bir yavaş sağlayıcıdaki kurtarma klasörü artık başlangıcı engelleyemiyor. Nodus küçük bir dizini kesin süre sınırıyla denetliyor ve sağlayıcı yanıt vermezse devam ediyor. Elle yapılan incelemeler de sınırlı, koruma ekranı tamamlanana kadar kasa renginde Nodus simgesini gösteriyor.",
    "Bağlı bir kasadan gönderilen eylemler artık klasik Nodus Server kullanıldığında da geliyor. Masaüstü, bir yazar sentezini yeniden üretmek dahil bu eylemleri Cloudflare ile aynı güvenli sözleşmeyle alıp işleyebiliyor ve sunucu bilgisayar sonucu doğrulayana kadar onları saklıyor.",
    "Genel belgeler artık güncel arayüzle eşleşiyor. README ve başlangıç kılavuzu İngilizce demo kasalarının yeni görüntülerini kullanıyor, geçerli gezinmeyi açıklıyor ve indirmelere, belgelere ve lisansa daha açık yollar sunuyor.",
  ],
  "4.2.5": [
    "Nodus artık macOS'ta kendini iki kez kurmuyor. Her güncelleme bir önceki sürümü kenara koyuyor ve orada temelli bırakıyordu, macOS da onu ayrı bir uygulama olarak görmeye devam ediyordu. Dock'taki iki Nodus simgesi buradan geliyordu. Bu sürümü açtığınızda o kopya kendiliğinden siliniyor ve neredeyse 2 GB disk alanı geri geliyor.",
  ],
  "4.2.4": [
    "Tarayıcının medya düğmesi yeniden doğruyu söylüyor ve söz dinliyor. Sayfadaki yedek oynatıcılardan herhangi biri durur durmaz sekmeyi duraklatılmış sayıyordu, bu yüzden zaten çalan bir ses için Oynat sunuyor ve basıldığında hiçbir şey yapmıyordu. Nodus artık aynı siteye ait çerçeveler ve özel bileşenler dahil sayfanın tamamına bakıyor ve gerçekten dinlediğiniz parça üzerinde işlem yapıyor.",
    "Medya panelini açmak artık siteyi yok etmiyor. Panel açıkken sayfa yerinde donuyor ve panel kapandığında olduğu gibi geri geliyor.",
    "Sağ tık menüsü metin alanlarında Kes, Kopyala ve Yapıştır seçeneklerini bu sırayla sunuyor. Adres çubuğu ve Nodus'un diğer tüm alanları da artık, daha önce hiçbiri görünmezken, kendi menüsüne sahip.",
    "Cmd veya Ctrl artı T yeni bir sekme açıyor, bir sayfayı okurken bile. Geri veya İleri düğmesine Cmd ya da Ctrl ile veya orta tuşla tıklamak da o sayfayı mevcut sekmeyi kıpırdatmadan yeni bir sekmede açıyor.",
  ],
  "4.2.3": [
    "Deep Research, daha geniş bir rapor sütunuyla tam ekran okuma görünümü kazanıyor. İnce bir çubuk ne kadar ilerlediğinizi gösteriyor ve yukarı döndüğünüzde başlık yeniden beliriyor. Kaynaklar kullanılabilir yüksekliğe daha iyi uyuyor ve alıntılanan her yazar doğrudan kendi dosyasını açıyor.",
    "Rapor alıntıları her açılışta külliyatla karşılaştırılıyor. Bir eserin yazarı veya yılı rapor üretildikten sonra düzeltildiyse Nodus, kaydedilmiş raporu değiştirmeden alıntıları, matrisi ve kaynakçayı görüntülenirken yeniliyor.",
    "Yazarlar ve editörler artık birbirine karıştırılmıyor. Bölümlerin fikirleri onları yazan kişilere bağlanıyor, yazarsız ciltler geçici bir işaretle editörün altında görünebiliyor ve dosyalar yazılan eserlerle düzenlenen eserleri ayırıyor. Güncelleme sırasında Nodus önceden kaydedilmiş imzaları da onarıyor.",
    "Nodus Browser, Google ile oturum açmayı daha anlaşılır biçimde ele alıyor. Engelleme sayfasından önce duruyor, işlemin sistem tarayıcısında tamamlanması gerektiğini açıklıyor ve orada devam edebilmeniz için başlangıç sitesini koruyor. Uyarıyı kapatınca önceki sayfa veya Nodus başlangıç sayfası geri geliyor, Geri düğmesi de Yer İmleri ya da Research Atlas'a doğru biçimde dönüyor.",
    "Bütünleşik wiki yeniden Nodus'un bir parçası gibi görünüyor. Kenar çubukları artık farklı renkli bloklar oluşturmuyor ve hem uygulamada hem web'de, açık ve koyu temalar arasında geçerken de ana içeriğin arka planını paylaşıyor.",
  ],
  "4.2.2": [
    "Nodus Browser artık sayfanın içinde arama yapıyor. Çubuğu açmak için Cmd veya Ctrl artı F tuşlarına basın, yazın ve Enter ya da Önceki ve Sonraki düğmeleriyle sonuçlar arasında ilerleyin. Yer İmleri ile Geçmiş arasındaki büyüteç aynı paneli açıyor ve arama büyük-küçük harfe duyarlı olabiliyor.",
    "Son sekmeyi kapatmak artık tarayıcıyı boş bırakmıyor ve iki başlangıç sayfası açmıyor. Başlangıç sekmesi otomatik olarak geri geliyor ve kasa seçici ilk andan itibaren önde görünüyor. Tarayıcıdan Ayarlar'a geçerken önceki sayfa artık yeni bölümün üzerine binmiyor.",
    "Deep Research ve Immersion kaynak penceresi yeniden kaydırılabiliyor. Pencere sabit boyutunu koruyor, sekme değiştirirken sıçramıyor ve açık temada artık koyu arka planı devralmıyor. Fikirler, eserler ve yazarlar arasında geçerken sekmeler durumlarını koruyor.",
    "Google, Nodus Browser gibi gömülü bir tarayıcıdan oturum açmaya izin vermiyor. Nodus artık bu girişimleri engelleme sayfasından önce durduruyor, sınırlamayı açıklıyor ve siteyi sistem tarayıcısında açmanıza imkân veriyor. Bu harici oturum Nodus ile paylaşılmıyor.",
  ],
  "4.2.0": [
    "Nodus Browser, birden fazla sekme, indirmeler, medya denetimleri ve siteye özel izinlerle güvenli ve bütünleşik bir araştırma tarayıcısı olarak geliyor. Research Atlas, yerel yer imleri ve geçmiş, sayfalar ve seçimler için Nodi eylemleri ve Nodus Connector aracılığıyla kaynakları ve PDF’leri doğrudan Kitaplığa kaydetme özelliklerini içeriyor.",
    "Konuları, aramaları, yazarları, dergileri, makaleleri, RSS akışlarını ve web sitelerini günlük ya da haftalık kontrollerle takip edebilirsiniz. Yenilikler genel bir gelen kutusunda toplanır, bildirim merkezine ve Nodi’ye ulaşır ve doğrudan açılabilir ya da Kitaplığa kaydedilebilir.",
    "Veritabanları sayfalar ve bloklar, gelişmiş özellikler, formüller, ilişkiler, rollup’lar, şablonlar, görevler, otomasyonlar, formlar, yorumlar, geçmiş ve izinler kazanıyor. Arama ve sanallaştırılmış görünümler yüz binlerce satırda bile akıcı kalıyor, Notion’dan içe aktarma ise çok daha aslına uygun çalışıyor.",
    "Deep Research genel araştırma, literatür taraması, araştırmanın güncel durumu, akademik tartışma, karşılaştırmalı analiz, kronolojik analiz ve kavramsal ya da kuramsal sentez arasında seçim yapmanızı sağlıyor. Her seçenek taramayı, planlamayı ve yazımı amaca uyarlar, rapor da kullanılan yaklaşımı ve modeli saklar.",
    "Deep Research ve Daldırma artık kalıcı vurgular, yorumlar ve yer imleri için eksiksiz bir sistemi paylaşıyor. Yeni kaynak alanı, rapordan ayrılmadan fikirleri, yazarları ve eserleri sekmelerde incelemenizi ve mevcut kaynakları Zotero’da ya da Nodus Kitaplığında açmanızı sağlıyor.",
    "Her seçim bir öncekini değiştirmeden birden fazla yazarı, fikri ve argüman haritasını karşılaştırmak için açık tutabilirsiniz. Aramalar, eksik üstveriye sahip içe aktarılmış kayıtlarla karşılaştığında artık başarısız olmuyor.",
    "Her kaydın ana eylemleri artık kaydırmaya gerek kalmadan Genel Kitaplık başlığında bulunuyor. Üstveri düzenleyicisi daha anlaşılır ve bir eki Finder’da gösterme işlemi bu eylemi sunan iki noktadan da güvenilir biçimde çalışıyor.",
    "Nodi’nin özgün boyutu artık en büyük boyut ve masaüstünüze uyarlamak için %40’a kadar küçültebilirsiniz. Bir yanıt aşamalı olarak gelirken sohbet artık sizi en alta çekmiyor ve baştan okumanıza izin veriyor.",
    "Büyük yedekler artık çok daha az bellek kullanılarak geri yükleniyor. Ekran şifre çözme, doğrulama ve çıkarma sırasında gerçek ilerlemeyi gösterirken önceki güvenlik kopyasını ve mevcut kurtarma mekanizmasını koruyor.",
  ],
  "4.1.6": [
    "Zotero içe aktarımı ekleri yeniden kopyalıyor. Bütün belgeleri kataloglayıp ilkini kopyalamadan hemen önce duruyordu, bu yüzden her denemede sıfır ek ve kitaplık başına bir hatayla bitiyordu, sürdürme denemeleri dahil. Artık kitaplığın tamamını dolaşıyor ve notları da dosyaları da getiriyor. Yine de bir şey başarısız olursa, mesaj her seferinde Zotero kullanılamıyor demek yerine gerçek nedeni veriyor.",
    "İkinci Zotero eşitlemesi artık yarıda kesilmiyor. Bir içe aktarım düzgün biter bitmez, bir sonraki tek bir öge bile okumadan duruyor ve kitaplığın artık var olmadığını söylüyordu, çünkü Nodus silinen ögeleri Zotero uygulamasının sunmadığı bir servise soruyordu. Bunun bedeli, Zotero’da sildiğiniz şeyin tam bir içe aktarımı yeniden yapana kadar yerel katalogda kalması. Kesintiye uğramış eşitleme uyarısı da artık takılı kalmıyor: eski tek bir hata, sonraki bir içe aktarımın düzgün bitmesine rağmen kendini kesintiye uğramış göstermesine yetiyordu.",
    "Galeriler onları nasıl bıraktığınızı hatırlıyor. Sıralama, okundu süzgeci ve ızgara ile liste arasındaki seçim kasa başına saklanıyor ve bir sonraki açılışta hâlâ orada duruyor, hem Deep Research’te hem öğretim ünitelerinde hem de Daldırma’da. Yazdığınız arama ile açık rapor oturumlar arasında hâlâ saklanmıyor, çünkü bunlar bir tercih değil bir andır.",
    "Açık bir rapora ya da daldırmaya dönmek artık galeriden geçmiyor. Bölümden çıkıp geri dönmek, ögeyi çizebilmek için yeniden okumayı gerektiriyordu ve bu sırada çizilen şey listeydi, sanki uygulama listeyi açıp raporunuza kendiliğinden tıklıyormuş gibi. Panel artık sessizce bekliyor ve yalnızca bekleme uzarsa bir gösterge çıkarıyor. Artık var olmayan bir oturum, paneli boş bırakmak yerine galeriye düşüyor.",
    "Çalışma ve öğretim düzenleme görünümünün başlığı artık çevriliyor. Arayüz başka bir dildeyken başlık, çevrilmiş bir üst başlık ile çevrilmiş bir yol arasında hâlâ İspanyolca «Cursos y asignaturas» olarak okunuyordu. Üç olası başlık artık arayüzün sekiz dilinde çıkıyor.",
  ],
  "4.1.5": [
    "Seçenekler şeridi artık işaretçiyi bıraktığınız yerde beliriyor. Önceden seçimin ilk satırının üzerinde duruyordu, bu yüzden bir paragrafı yukarıdan aşağıya sürüklemek onu baktığınız yerden uzağa bırakıyordu. Ayrıca seçim büyürken onu izlemek yerine bırakmanızı bekliyor. Klavyeyle yapılan bir seçimde şerit metin imlecini izliyor. Bu hem okuyucu için hem de çalışma alanı, çalışma ve öğretim not düzenleyicileri için geçerli.",
    "Kayıtlı bir vurguya bastığınızda artık şeridin tamamı yeniden açılıyor. Önceden yalnızca silmeyi sunuyordu. Artık renkler, yorum, kopyalama, yer imi ve Nodi'de alıntılama elinizin altında, hâlihazırdaki rengi işaretli ve çöp kutusu en sonda. Bir vurgunun rengini değiştirmek artık oradan yapılıyor.",
    "Nodi'ye ya da araştırma sohbetine soru sormak artık pencereyi dondurmuyor. Benzerlik araması bütün külliyatı tek seferde tarıyor ve yanıt gelmeye başlayana kadar uygulamayı kıpırdatmıyordu. Artık külliyatı bölümler hâlinde tarıyor ve tam olarak aynı sonuçları veriyor. Ayrıca yeni bir sohbet etkin kasa zaten seçili olarak başlıyor, çünkü sorduğunuz şey neredeyse her zaman odur. Tüm kasalar bir tık uzağınızda kalmayı sürdürüyor.",
    "Bir MCP istemcisinin yaptığı aramalar artık Nodus penceresini engellemiyor. Başka bir uygulamadan fikir ya da pasaj aramak, ekranda bunu açıklayan hiçbir şey olmadan Nodus'u arkada donduruyordu, üstelik turdaki her arama için yeniden. Bu iki arama artık külliyatı bölümler hâlinde tarıyor ve aynı sıralamayı veriyor.",
  ],
  "4.1.4": [
    "Nodus artık nodusresearch.com adresinde yeni bir eve sahip. Yeni site wiki’yi, kılavuzları, etkileşimli demoları, sık sorulan soruları, blogu ve katkıda bulunma sayfasını bir araya getiriyor. İlk bakışta yönünüzü bulmanız için yeniden tasarlandı ve küçük ekranlarda daha iyi çalışıyor. Uygulama size bunu yalnızca bir kez bildirecek ve bildirim merkezi yeni adresi açacak.",
    "Otomatik yedeklemeler ve bağlı kasaların yayımlanması artık uygulamayı engellemiyor. Ağır işler ana pencerenin dışında çalışıyor, sınırlı bellek kullanıyor ve harici bir süreç takılırsa durduruluyor. Büyük bir kasa şifrelenirken, sıkıştırılırken veya sunucuya gönderilirken Nodus’u kullanmaya devam edebilirsiniz. Başarısız yayımlar yeniden denemeden önce bekliyor ve değişmeyen veriler yeniden oluşturulmuyor.",
    "Cloudflare üzerindeki bir Nodus Cloud dağıtımı artık ilk yönetici hesabını oluşturabiliyor. Üretim hizmeti, test ortamının kabul ettiği bir parola işlemini reddediyordu. Bu yüzden sihirbaz her zaman 500 hatasıyla bitiyor ve sunucuyu başlatamıyordu. Kurulum artık Cloudflare sınırına uyuyor, mevcut parolalarla uyumluluğu koruyor ve bir şey başarısız olduğunda sunucunun döndürdüğü nedeni gösteriyor.",
    "Bildirim merkezini yenilemek artık net bir yanıt veriyor. Düğmeye bastıktan sonra Nodus listenin güncellenip güncellenmediğini, yeni bir şey olmadığını, duyuruların devre dışı olduğunu veya kaynağa ulaşılamadığını bildiriyor. Ağ başarısız olduğunda liste son geçerli kopyasını koruyor.",
  ],
  "4.1.3": [
    "İçinde okuduğunuz bölümler artık içeriden yeniden açılıyor. Deep Research, Daldırma ve Kitaplık sekmeleri açık bıraktığınız raporu, daldırmayı ya da belgeyi listenin aramasıyla ve sıralamasıyla birlikte geri getiriyor. Bir daldırma bıraktığınız adıma dönüyor. Yazmakta olduğunuz şey geri yüklenmiyor, çünkü o bir yer değil iştir.",
    "Bir rapor kaldığınız yerden yeniden açılıyor. Nodus piksel konumu yerine üst kenarın altında hangi bloğun durduğunu saklıyor, bu yüzden pencere genişliğini ya da yazı tipini değiştirmek onu artık kaydırmıyor. Rapor büyümeyi bitirene kadar yer korunuyor ve tekerleğe ya da klavyeye dokunduğunuz anda bırakılıyor. Bir çeviri uygulamışsanız yer yaklaştırılmak yerine bırakılıyor, çünkü o başka bir dizgidir.",
  ],
  "4.1.2": [
    "Bir yazar dosyası birçok noktada iyileşiyor. Eserleri artık fikirlerinden önce görünüyor, birini ilk kez tanırken izlenen sırayla aynı. Bağlantılı yazarlar listesi en güçlü beş ilişkiyi gösteriyor ve tam listeyi ayrı bir pencerede açıyor, ayrıca artık açık modda doğru görünüyor. Dosyanın açtığı pencereler de artık başlık çubuğunun üzerinde renkli bir şerit bırakmıyor.",
    "Her bölüm nerede bıraktığınızı hatırlıyor. Fikirler, Yazarlar, Genel Kitaplık, Argüman Haritası veya Çalışma Alanına döndüğünüzde filtreler, sıralama, etkin sekme ve bulunduğunuz satır geri yüklenir. Kasa değiştirmek başka bir kasanın hafızasını asla taşımaz.",
    "Okuyucunun seçim şeridi artık açık moda uyum sağlıyor. Düğmeleri artık önceki koyu vurguyu korumuyor ve renk diskleri beyaz zemin üzerinde tekrar görünür bir kenarlığa kavuşuyor.",
    "Cloudflare dağıtım sihirbazı artık sekiz arayüz dilinin tümünü konuşuyor. Projeyi kabul etmeden önce Nodus, hesabınızda tam olarak neyin oluşturulacağını ve hangi izinlerin verileceğini tamamen çevrilmiş biçimde gösteriyor.",
  ],
  "4.1.1": [
    "Genel Kitaplık artık kendi seçenekler penceresine sahip. Eklediğiniz dosyaların nasıl adlandırılacağına karar verirsiniz: yazar, yıl ve başlıktan kurulan üç biçim ve bunun hangi dosya türlerine uygulanacağı. Okunabilir kopyanın otomatik hazırlanmasını da kapatabilirsiniz. Bir notu silmek artık onay ister.",
    "Kapsam, etkin kasayı açtığınızda kayıtlı sorularınızı geri getiriyor. Arka arkaya birkaç tane başlatabilirsiniz ve bunlar sırayla, biri bitince diğeri, çakışmadan işlenir. Bir soruyu silmek önce onay ister.",
    "Çelişkiler artık grafiğin geri kalanı gibi anlamsal atlasta çiziliyor. Görünüm sınırlı bir boyutta kalıyor ve gösterdiği her tartışmanın iki tarafını da koruyor. Önceden tartışmanın yalnızca bir tarafı elde kalabiliyordu.",
    "Düzenleyici ve pencerelerle ilgili üç ayrıntı düzeltildi. Eş anlamlılar düğmesi kullanıldıktan sonra artık belirgin bir çerçeveyle kalmıyor. Alıntıları ve bağlantıları koruyan iç işaretler, metin iyileştirmelerinde ve belgede görünmeyi bırakıyor. Nodi güncelleme ve yenilik pencerelerinde hemen çiziliyor ve fikir türü işaretleri yeniden yuvarlak.",
    "Kendi Nodus Cloud kurulumunuzu kendi Cloudflare hesabınızda çalıştırabilirsiniz. Ayarlar, veritabanını ve depolamayı oluşturan ve ücretsiz bir adres yayımlayan resmî Cloudflare sihirbazını açar. Nodus kimlik bilgilerinizi ya da o hesap üzerinde herhangi bir yetkiyi asla almaz. Yayımlanan kod sizindir ve siz istediğinizde güncellenir.",
    "Nodus sitesi, her kasa türü için el kitapları içeren eksiksiz bir wiki kazanıyor. Her bölüm ekranları gerçek görüntülerle anlatıyor ve telefondan da rahatça okunuyor. El kitapları ayrıca PDF olarak indirilebiliyor.",
  ],
  "4.1.0": [
    "Yazarlar, Fikirler ve Argüman Haritası artık Kitaplık görünümünü kullanıyor. Listeler üst verileri, etiketleri ve filtreleri bir araya getiriyor, her öğe sentezi, ilişkileri ve içeriği düzenli bir sekmede açıyor. Araştırmanın Durumu da Kapsam, Tartışmalar ve Boşlukları aynı görsel dilde birleştiriyor.",
    "Çalışma alanı artık her kasada not ve fikirlerden oluşan bir kitaplık gibi davranıyor. Etiket ekleyebilir, etiketlere göre filtreleyebilir, birden fazla öğe seçebilir, sağ tıkla işlemleri açabilir ve silinen çalışmaları Çöp Kutusundan geri getirebilirsiniz.",
    "Yayımlanan Kitaplık hiyerarşik koleksiyonları, üst verileri ve kaynakçalarıyla telefona geliyor. Temiz Markdown metnini okuyup vurgulayabilir, görselleri görebilir, belgeleri çevrimdışı tutabilir ve seçili ya da tüm indirmeleri silebilirsiniz. Özgün dosya tanımlanır ve gelecekteki bir sürüme ayrılmış olarak kalır.",
    "Düzenleyici, profesyonel yazma araçlarını masaüstü ve telefon arasında paylaşıyor. Metin seçildiğinde biçimlendirme, bağlantılar, renk, başlıklar ve gerçek simgelerle yapay zekâ iyileştirmeleri görünür. Model seçici arama içerir, yatay kaydırmayı kaldırır ve her seçeneği her genişlikte okunabilir tutar.",
    "Nodus Server hesap ve alan yönetimini geliştiriyor. Bir hesap farklı izinlerle birden fazla kasaya erişebilir ve bu erişimler daha sonra düzenlenebilir. Alanları yeniden adlandırabilir, kimlikleri ve adresleri kopyalayabilir, parolanızı doğruladıktan sonra e-postayı değiştirebilir ve her kasa türünü gerçek renginden tanıyabilirsiniz.",
    "Gezinme dar pencerelere daha iyi uyum sağlıyor. Kenar çubuğu ortalanmış N harfini kaybetmeden yalnızca simgelere küçülebiliyor, kaydırma çubuğunda kasa vurgu rengini kullanıyor ve önemli denetimleri görünür tutuyor. Üst üste binmeler, arama alanları ve yanlış temanın renklerini koruyan yüzeyler de düzeltildi.",
    "Bildirimler başlıktan ve Nodi içinden elle yenilenebilir. Aynı belge ya da rapordaki değişiklikler, gelen kutusunu her vurguyla doldurmak yerine tek bir açılabilir kartta gruplanır. Güncelleme ve yenilik pencereleri daha az grafik işi ve bellek kullanırken tasarımlarını korur.",
    "Chrome bağlayıcısı Chrome Web Store üzerinden kurulumu öneriyor ve elle indirilen ZIP seçeneğini koruyor. Otomatik bağlantıyı sürdürür ve akademik bağlantıları gerçek PDF dosyasına çözer. Word içinde koyu tema ve bozuk pasajlar düzeltilir, CSL seçici ise Nodus’ta kurulu stilleri arar ve gerçek zamanlı yeniler.",
    "Nodus Toolkit kenar çubuğunda tek bir giriş olarak kalıyor. Uygulamaları geliştirme etiketleri olmadan aynı başlığı ve görsel sunumu paylaşıyor, site de ana sayfa ile demolarında hem masaüstünde hem telefonda aynı başlığı kullanıyor.",
  ],
  "4.0.1": [
    "Chrome bağlayıcısı Nodus içinde etkinleştirdiğiniz anda artık otomatik olarak eşleşiyor. Gereksiz yerel onay penceresi kaldırıldı ve belirtecini iptal ederseniz bağlayıcıyı yeniden açtığınızda tarayıcı kendiliğinden yenisini alıyor.",
    "Akademik tam metin bağlantıları adresleri PDF ile bitmese bile artık izleniyor. Nodus, Dialnet ve OJS gibi sayfalardan geçiyor, gerçek PDF imzasını doğruluyor ve temiz Markdown metnini HTML görüntüsünden değil makaleden hazırlıyor.",
  ],
  "4.0.0": [
    "Kitaplık, Global ve Bu kasa kapsamlarını tek ekranda birleştirir. Nodus 3'ten güncelleyenler başlangıçta derlemlerini, filtrelerini, analizlerini ve izlenen koleksiyonlarını korur ve kasalar arası kitaplığı istedikleri zaman etkinleştirebilir.",
    "Global geçiş isteğe bağlıdır, envanteri, alanı ve ilerlemeyi gösterir ve kaynak kasaları değiştirmeden iptal edilebilir, sürdürülebilir veya geri alınabilir. Veriler dönüştürülmeden önce Nodus 4'ün ilk açılışı v4 öncesi bir kurtarma kopyası oluşturup doğrular.",
    "Nodus artık Zotero olmadan bir kitaplığı yönetebilir. Kaynakları, yazarları, etiketleri, ilişkileri, ekleri ve koleksiyonları oluşturup düzenleyin, akıllı aramaları ve çöp kutusunu kullanın, tanımlayıcıları çözün ve çevrimdışı içe aktarma, dışa aktarma ve atıf üretin.",
    "Kitaplık günlük çalışmaya uyum sağlar. Dosyaları bir koleksiyona sürükleyin, sağ tıkla işlemleri açın, sütunları yapılandırıp taşıyın ve kaydı Nodus'un çıkarmasına izin verin. Kısa belgeler ilerlemeyi gösterir, uzunlar özgün dosya açılırken arka plan kuyruğuna girer.",
    "Temiz okuyucu özgün dosyayı ayrı tutar ve metni, sayfaları, görselleri, tabloları ve şekilleri birbirine bağlar. Vurguları, notları, bölüm yer imlerini ve sohbet sorularını desteklerken kesin parmak izleri eski analizlerin güncel görünmesini engeller.",
    "Okuyucu temiz Markdown, PDF, EPUB, belgeler, çalışma sayfaları ve görselleri kompakt sekmelerde açar. Arama tüm biçimlerde çalışır, sürekli ve tek sayfa görünümleri yakınlaştırırken vurguları korur ve sohbet belge ile kasadan alıntı yapmak için Nodi yeteneklerini paylaşır.",
    "Atıflar canlı kaynaklar, notlar ve bibliyografyalarla Kitaplık, Word ve LibreOffice'e gelir. Stil seçiciler kısa çizgi veya aksana bağlı olmadan arar ve yönetici lisanslarını koruyarak resmî CSL deposundan ya da Zotero'nuzdan stil yükler. Tarayıcı bağlayıcısı sayfa ve dosyaları koleksiyon ve etiketlerle ekler.",
    "Nodus 4 yalnızca AGPL-3.0 kapsamında yayımlanır. Nodus Hakkında bölümü bu sürümün lisansını ve tam kaynak kodunu gösterir, Nodus Server da ağ üzerinden kullanan herkese aynı bağlantıyı sunar.",
  ],
  "3.2.7": RELEASE_3_2_7_TR,
  "3.2.6": RELEASE_3_2_6_TR,
  "3.2.5": RELEASE_3_2_5_TR,
  "3.2.4": RELEASE_3_2_4_TR,
  "3.2.3": RELEASE_3_2_3_TR,
  "3.2.2": RELEASE_3_2_2_TR,
  "3.2.1": RELEASE_3_2_1_TR,
  "3.2.0": RELEASE_3_2_0_TR,
  "3.1.0": RELEASE_3_1_0_TR,
  "3.0.4": RELEASE_3_0_4_TR,
  "3.0.3": RELEASE_3_0_3_TR,
  "3.0.2": RELEASE_3_0_2_TR,
  "3.0.1": RELEASE_3_0_1_TR,
  // Index-matched with RELEASE_3_0_0_HIGHLIGHTS — keep this order.
  "3.0.0": [
    "Tarihsel toplulukları kişi kişi incelemek için yeni Prosopografi kasası. Kaynak yakalama ve eleştirisi, kimlik çözümleme, kanıtıyla birlikte olgucuklar, topluluklar, kohortlar ve anketler, arama, katmanlı ağ çözümlemesi ve veri alışverişi: kanıt, verinin arkasında durmak yerine ona yapışık gelir.",
    "Tarihsel arşivlerle çalışmak için yeni Birincil kaynaklar kasası. Depolar ve arşiv hiyerarşisi, yakalama oturumları, çalışma derlemleri, şablonlar, görüntüsüyle birlikte dosyalar, gözden geçirilmiş metin, alıntılar ve kanıt bağlantıları; ayrıca harita, kronoloji, kişiler, ilişkiler, notlar ve araştırma. Sentetik belgeler, üretilmiş görüntüler ve gazetteer'dan gelen gerçek yerlerle geri alınabilir bir örnek belge derlemi içerir.",
    "Sözlü tarih ve gazetecilik için yeni Tanıklıklar kasası. Birimi ne kayıt ne de deşifredir: hazırlığı, katılımcıları, oturumları, orijinal dosyaları, deşifreleri ve yapıldığı anlaşmasıyla birlikte görüşmenin tamamıdır. Menü sekiz girişte kalır — Ana sayfa, Ara, Görüşmeler, Katılımcılar, Karşılaştırmalar, Notlar, Toolkit ve Ayarlar — çünkü geri kalan her şey her görüşmenin içinde olur.",
    "Dünyalar kurmak ve onların içinde yazmak için yeni Worldbuilding kasası. Tam künyeli karakterler, 37 türle ağaç biçiminde yerler, hizipler ve kültürler, çift sıralı sahneler —dünyanın günü ve anlatının sırası—, kimin bildiğini ve ne zamandan beri bildiğini kaydeden sırlar ve çağları ile aylarıyla kendi takvimi. Bir karakter, üzerine kurmaca katmanı eklenmiş bir kişidir; bu yüzden ikinci bir ontolojiye gerek kalmadan hısımlığı, yaşam olaylarını, yerleri ve portreyi devralır.",
    "Akademik Kitaplık tek bir soru çevresinde düzenlendi: bu yapıtı artık kullanabilir miyim? Boru hattının beş durumu okunur tek bir Durum'a iner, on iki kolon sekize düşer, her satırın bir ana eylemi olur, süzgeçler tüm derlemi sorgulayan hazır ayarlara dönüşür ve yapıt başına bir döküm her adımı ayrı ayrı yeniden denemenize izin verir. İki dizin verdikleri şeyle adlandırılır —anlamsal arama ve alıntılanabilir metin— ve özetinden çözümlenmiş bir yapıt artık «metinsiz» sayılmaz.",
    "Şecere, görünenin denetimini kazanıyor: ağacın dallarını gizleyip gösterebilir, aranabilir olan kendi olgu türlerinizi oluşturabilir, bir olguyu kaydederken önceden yapılandırılmış bir yer seçebilir ya da oluşturabilirsiniz; takvim de birden çok gün süren olayları sonunda kesintisiz tek bir çubuk olarak çiziyor.",
    "Öğretim, Çözümle grubunu kazanıyor —dersin kendi derlemi üzerinde Sohbet, Fikirler ve Çizge— ve «Ders üniteleri»ni hedef kitlesi olan bir Deep Research'e dönüştürüyor: aynı malzeme, dersi verecek kişi için bir plan ya da öğrencilere verilmeye hazır notlar üretir ve hedef kitle, sona eklenmek yerine yedi dilde üç istemin tamamından geçer.",
    "MCP sunucusu ve Nodus Server yeni kasalarla eşitlendi: Worldbuilding, Birincil kaynaklar, Prosopografi ve Tanıklıklar artık anlık görüntülerde yer alıyor, araçlarını sunuyor ve diğerleriyle aynı doğrulamalardan geçiyor.",
    "Zotero'daki Nodus çubuğu kendi kendine bağlanıyor. Önceden yapılandırmasını yalnızca açılışta bir kez okuyordu; bu yüzden Zotero'yu Nodus'tan önce açtığınızda elle «Bağlantıyı sına»ya basana kadar «bağlı değil» durumunda kalıyordunuz. Artık artan beklemeyle yeniden dener, Zotero'ya dönüşte, ayarları açtığınızda ve bir ileti göndermeden önce yeniden dener; başka bir kapıda yeniden başlayan ya da belirtecini değiştiren bir Nodus'un peşinden gider. Eklenti 3.0.0.",
    "Word yardımcı pilotu gezinmesini düzeltiyor ve sonunda kendi dilinizde görünüyor. Kurulum yardımcısı da «Zotero 7'nin yerel API'si» sözünü bırakıyor: Nodus'un konuştuğu şey, Zotero'nun Web API v3'ün yerel gerçekleştirimidir ve artık yedi dilde bunu söylüyor.",
    "Nodi sonunda Nodus'ta gerçekten ne olduğunu biliyor: gerçekleştirilmiş Toolkit'i, kullanılabilir kasaları, sunucunun yol haritasını, işbirliğini ve planlanan iOS ile iPadOS uygulamalarını anlatıyor. Worldbuilding'de ayrıca dünya sohbetiyle aynı dayanak ve aynı alıntılarla yanıt veriyor.",
    "Türkçe, hısımlık terimleri dâhil Nodus'un yedinci eksiksiz dili oldu ve Toolkit'in bütün yüzeyleri sonunda çevrildi.",
    "İlk açılış değişti: kılavuz girişi tek başına gösteriyor ve gerisinin nerede olduğunu söylüyor; ardından bir ekran, size «Ana» adlı akademik bir kasa vermek yerine ilk kasanıza ad vermenizi ve kipini seçmenizi sağlıyor. Yayımlanmış on eğitimin tamamı Ayarlar'da, sekmeli ve arama kutulu dört rafta duruyor; her kasanın kendi eğitimi ise o kasayı oluşturduğunuzda çıkıyor.",
    "Yapay zekâ yapılandırması artık sonraya bırakılabiliyor ve artık istemediğiniz bir model indirmesi, başlatıldığı yerden iptal edilebiliyor.",
    "Öner ya da bildir bölümü artık 0'dan 10'a isteğe bağlı bir anket içeriyor —kapsam, kullanılabilirlik, performans, kararlılık ve tasarım— ve dilediğinizi yazacak yer bırakıyor. Bütün yanıtlar her seferinde yeni bir kayıt açmak yerine tek bir paylaşımlı açık başlığa gidiyor; Nodus sürümünüz ve işletim sisteminiz önceden doldurulmuş oluyor.",
    "Her gün fark edilen üç düzeltme: PDF raporları kasa başına markasını birleştiriyor ve bazı okuyucuların kapak görüntüsünün çevresine çizdiği gri şeritlerden kurtuluyor, kenar çubuğu özelleştirmesi genel yerine kasa başına oluyor ve görüntüler yerel önbellek üzerinden yükleniyor ve özgün çözünürlüğünde indirilebiliyor.",
  ],
  "2.7.0": [
    "Nodus eğitimleri artık uygulamadan çıkmadan video olarak izlenebilecek. İlk çalıştırmada nasıl öğrenmeyi tercih ettiğiniz sorulur - eğitimleri izleyin veya kılavuzu okuyun - ve Ayarlar → Eğitimler, yerleşik bir oynatıcıyla, kasalar arasında paylaşılan izlenen bir bayrakla ve yazılı kılavuzla her zaman çevrimdışı yol olarak bir tık uzakta olan aynı tabloyu açar. Her kasanın rehberli turu kendi videosunu da sunuyor ve ne zaman yeni bir tane yayınlasak katalog kendi kendine yenileniyor.",
    "Otomatik yedeklemeler artık uygulamayı dondurmaz. Arşiv artık ana süreci engellemeden sıkıştırılıyor ve şifreleniyor, böylece büyük bir kitaplık her yarım saatte bir takılmayı durduruyor; Nodus Sunucu senkronizasyonu, kendi sıkıştırmasıyla aynı şeyi yapar. Yedekleme biçimi değişmez ve mevcut yedeklemeler tam olarak eskisi gibi geri yüklenir.",
    "Nodi tekrar anında yanıt veriyor ve listeleri çalışıyor. Hızlı notlar ve sohbet artık satırlarını sıkıştırmak ve metni ortasından kırpmak yerine kaydırılıyor ve ana işlem meşgulken maskot artık donmuyor.",
    "İki arayüz rötuşu: Başlığın Senkronizasyon düğmesi artık vurgu rengiyle dolu değil ve artık rayın geri kalanıyla eşleşiyor ve kişi dosyasındaki ekleme düğmeleri (ilişkiler, yerler, ad çeşitleri ve yaşam olayları) araç ipucu içeren bir simgeye daraltılıyor, böylece her bölümün başlığı ve açıklaması yeniden tek satıra sığıyor.",
    "Word yardımcı pilotunun yüklenmesi artık Office'in eklenti önbelleğine etki etmiyor. Bu, Microsoft'un tavsiye etmediği önbellekten tek tek dosyaları silmek için kullanılır ve her Word eklentisinin yüklenememesine neden olabilir; Artık Ayarlar'dan yeniden yüklemek ve Word'ü yeniden açmak yeterli. Eklenti kılavuzu, gerçek yükleme akışını ve bunun Ofis tarafındaki bir arızadan nasıl ayırt edileceğini belgelemektedir.",
  ],
  "2.6.3": [
    "Zotero için Nodus eklentisi artık kendisini güncel tutuyor: Zotero'nun kendi eklenti güncelleyicisine kaydoluyor ve her yeni sürümü, Zotero tarafından doğrulanan ve yeniden başlatıldığında uygulanan en son GitHub Sürümünden otomatik olarak yüklüyor. Varsayılan olarak açıktır ve önce onay isteyen Ayarlar'dan kapatılabilir.",
    "Zotero için Nodus asistanı, uzun PDF'ler hakkında doğru yanıtlar verir: bir belge haritası ona gerçek sayfa gerçeklerini (toplam, güncel, ilk ve son) verir, böylece bunları artık tahmin etmez ve \"geçerli sayfa\", \"son sayfa\" veya \"sayfa N\" ile ilgili sorular tam olarak bu sayfaları getirir. İlk yanıt artık tüm belgenin dizine eklenmesini beklemiyor: yalnızca temel yerleştirmeler hesaplanır ve geri kalanı arka planda devam eder.",
    "Nodus Server artık yalnızca açık olan kasayı değil, bağlı olan tüm kasaları arka planda yayınlıyor: Kasalar arasında geçiş yapmak, senkronize olmaya ve hizmet vermeye devam ettikleri için artık diğer kasaları eskitmiyor. Ayarlar artık tüm bağlantılarınızı durumlarıyla birlikte listeliyor ve her birini ayrı ayrı senkronize edebilir veya bağlantısını kesebilirsiniz.",
    "Ses üretimi daha güvenilirdir: Görünümden ayrılsanız bile anlatım devam eder ve geri döndüğünüzde ilerlemesi geri yüklenir, Derin Araştırma raporu özeti artık iki kez okunmaz ve uzun bölümler artık kelimenin ortasında kesilmez. Local Whisper transkripsiyonu artık ekran değiştirdiğinizde iptal edilmek yerine arka planda da tamamlanıyor.",
    "Deep Research PDF raporları daha gösterişli bir tasarıma sahip: Nodus marka işaretini taşıyan temiz bir kapak sayfası, ortalanmış yönetici özeti, otomatik bölüm numaralandırması ve kompakt, tablo tabanlı izlenebilirlik matrisi.",
  ],
  "2.6.2": [
    "Zotero eklentisi artık indekslemeyi, metni neredeyse anında ayıklayıp parçalara ayıran bir Hızlı indekse ve asistanı engellemeden arka plandaki yerleştirmeleri hesaplayan bir Tam indekse ayırıyor. OCR artık her zaman çalışmak yerine isteğe bağlı olarak çalışıyor ve tek bir belge okunurken, diğer okuma araçlarının hızıyla eşleşecek şekilde tam metin doğrudan bağlamda kullanılıyor.",
    "Anlamsal arama daha verimlidir: az sayıda sonuç olduğunda ekstra model çağrıları atlanır, alıntı onarımı yapılandırılabilir ve aracılı arama turları ayarlanabilir (varsayılan olarak 1). Paralel ve yerel yerleştirmelerdeki OCR işlemleri, mümkün olduğunda WebGPU'yu kullanır ve Wasm'a geri döner.",
  ],
  "2.6.1": [
    "Zotero için Nodus artık nicelenmiş E5 küçük modeliyle tamamen yerel, çok dilli semantik aramayı içeriyor. Model bir kez indirilir, cihazda çalışır ve yerleştirme API kurulumunu ve maliyetini ortadan kaldırır; sıkıştırılmış indeksler ve bunların vektörleri Zotero profilinde kalır.",
    "Uzun PDF'ler sayfa, sütun ve paragrafa göre yeniden oluşturulur; tekrarlanan üstbilgiler ve altbilgiler kaldırılırken tam alıntılar ve vurgulamalar için koordinatlar korunur. Sınırlı bir avlayıcı, gerektiğinde OCR ve görsel analizle aramaları yeniden formüle edebilir, sayfa aralıklarını inceleyebilir ve yanıtlamadan önce iki tur boyunca kanıtları genişletebilir.",
    "Yenilikler modunda, Nodus'un bağlantılı N'si, eklenti iyileştirmelerini bir bakışta tanımlamak için Z'ye döner. Zotero'nun içinde eklenti normal Nodus N'yi koruyor.",
    "Araçlar, Nodus Uygulamalarını tanıtıyor: kullanıma hazır bir başlangıç ​​kataloğuyla eksiksiz, çalışan mini uygulamalar (oyunlar, hesap makineleri, planlayıcılar, anketler) oluşturmak için yapay zekayı kullanın. Her uygulama, başkalarının telefonlarından katılabilmesi için bir QR kodu veya PIN ile canlı olarak paylaşılabilir.",
    "Yeni Nodus Çeviri aracı: yapıştırılan metni, dosyaları ve Zotero eklerini seçtiğiniz AI modeliyle çevirin. DOCX ve EPUB yapısını korur ve görünür metni değiştirirken düzeni, görüntüleri ve sayfa geometrisini koruyan bir PDF faks modu içerir.",
    "FLUX.2 Klein ile yerel görüntü oluşturma: API olmadan, kullanım başına maliyet olmadan ve üçüncü taraflara herhangi bir bilgi gönderilmeden doğrudan kendi makinenizde görüntüler oluşturan isteğe bağlı, Apache-2.0 lisanslı bir model indirme.",
    "Deep Research, Immersion ve Writing Workshop artık raporları bir kapak sayfası, içinde gezinilebilir bir içindekiler tablosu, vurgulanan ölçümler ve numaralandırılmış bölümlerle birlikte profesyonelce tasarlanmış PDF'ler olarak dışa aktarıyor.",
    "Deneysel Nodus Sunucusu: Bir kasanın filtrelenmiş, salt okunur bir kopyasını, OAuth korumalı bir MCP tüneli aracılığıyla ChatGPT veya Claude'dan uzaktan erişimle bir sınıf veya çalışma grubuyla paylaşın. Kendi Docker ana makinenizde çalışır, güvenli bir yönetici şifresi gerektirir ve yalnızca Nodus Masaüstünden giden HTTPS trafiğini kabul eder.",
    "Zotero için Nodus asistanı çok daha yetenekli hale geliyor: aynı zamanda okuyucu açılır penceresinde de görünüyor, açık belge veya seçilen birkaç öğe hakkında yanıt veriyor, en alakalı pasajları otomatik olarak vurgulayabiliyor ve konuşmayı bir Zotero notu olarak kaydedebiliyor.",
    "Zotero için Nodus'taki yeni temsilci modu: Konuşmadan notlar, vurgular, etiketler veya alan değişiklikleri oluşturmayı önerir ve her eylemi uygulamadan önce onayınızı ister.",
    "Zotero için Nodus eklentisi artık doğrudan Ayarlar'dan yüklenip güncellenebiliyor ve ayrıca Zotero'ya manuel olarak yüklemeyi tercih eden herkes için her Nodus sürümünde bir .xpi dosyası olarak yayınlanıyor.",
    "Yeni bağlantılı iş akışlarına katılım kılavuzu: Yerel MCP sunucusunun ne zaman kullanılacağını, yeni Nodus Sunucusunun ne zaman kullanılacağını, Zotero'da nasıl çalışılacağını ve Araç Takımının tamamının neler sunduğunu açıkça açıklıyor.",
  ],
  "2.6.0": [
    "Zotero için Nodus artık nicelenmiş E5 küçük modeliyle tamamen yerel, çok dilli semantik aramayı içeriyor. Model bir kez indirilir, cihazda çalışır ve yerleştirme API kurulumunu ve maliyetini ortadan kaldırır; sıkıştırılmış indeksler ve bunların vektörleri Zotero profilinde kalır.",
    "Uzun PDF'ler sayfa, sütun ve paragrafa göre yeniden oluşturulur; tekrarlanan üstbilgiler ve altbilgiler kaldırılırken tam alıntılar ve vurgulamalar için koordinatlar korunur. Sınırlı bir avlayıcı, gerektiğinde OCR ve görsel analizle aramaları yeniden formüle edebilir, sayfa aralıklarını inceleyebilir ve yanıtlamadan önce iki tur boyunca kanıtları genişletebilir.",
    "Yenilikler modunda, Nodus'un bağlantılı N'si, eklenti iyileştirmelerini bir bakışta tanımlamak için Z'ye döner. Zotero'nun içinde eklenti normal Nodus N'yi koruyor.",
    "Araçlar, Nodus Uygulamalarını tanıtıyor: kullanıma hazır bir başlangıç ​​kataloğuyla eksiksiz, çalışan mini uygulamalar (oyunlar, hesap makineleri, planlayıcılar, anketler) oluşturmak için yapay zekayı kullanın. Her uygulama, başkalarının telefonlarından katılabilmesi için bir QR kodu veya PIN ile canlı olarak paylaşılabilir.",
    "Yeni Nodus Çeviri aracı: yapıştırılan metni, dosyaları ve Zotero eklerini seçtiğiniz AI modeliyle çevirin. DOCX ve EPUB yapısını korur ve görünür metni değiştirirken düzeni, görüntüleri ve sayfa geometrisini koruyan bir PDF faks modu içerir.",
    "FLUX.2 Klein ile yerel görüntü oluşturma: API olmadan, kullanım başına maliyet olmadan ve üçüncü taraflara herhangi bir bilgi gönderilmeden doğrudan kendi makinenizde görüntüler oluşturan isteğe bağlı, Apache-2.0 lisanslı bir model indirme.",
    "Deep Research, Immersion ve Writing Workshop artık raporları bir kapak sayfası, içinde gezinilebilir bir içindekiler tablosu, vurgulanan ölçümler ve numaralandırılmış bölümlerle birlikte profesyonelce tasarlanmış PDF'ler olarak dışa aktarıyor.",
    "Deneysel Nodus Sunucusu: Bir kasanın filtrelenmiş, salt okunur bir kopyasını, OAuth korumalı bir MCP tüneli aracılığıyla ChatGPT veya Claude'dan uzaktan erişimle bir sınıf veya çalışma grubuyla paylaşın. Kendi Docker ana makinenizde çalışır, güvenli bir yönetici şifresi gerektirir ve yalnızca Nodus Masaüstünden giden HTTPS trafiğini kabul eder.",
    "Zotero için Nodus asistanı çok daha yetenekli hale geliyor: aynı zamanda okuyucu açılır penceresinde de görünüyor, açık belge veya seçilen birkaç öğe hakkında yanıt veriyor, en alakalı pasajları otomatik olarak vurgulayabiliyor ve konuşmayı bir Zotero notu olarak kaydedebiliyor.",
    "Zotero için Nodus'taki yeni temsilci modu: Konuşmadan notlar, vurgular, etiketler veya alan değişiklikleri oluşturmayı önerir ve her eylemi uygulamadan önce onayınızı ister.",
    "Zotero için Nodus eklentisi artık doğrudan Ayarlar'dan yüklenip güncellenebiliyor ve ayrıca Zotero'ya manuel olarak yüklemeyi tercih eden herkes için her Nodus sürümünde bir .xpi dosyası olarak yayınlanıyor.",
    "Yeni bağlantılı iş akışlarına katılım kılavuzu: Yerel MCP sunucusunun ne zaman kullanılacağını, yeni Nodus Sunucusunun ne zaman kullanılacağını, Zotero'da nasıl çalışılacağını ve Araç Takımının tamamının neler sunduğunu açıkça açıklıyor.",
  ],
  "2.5.4": [
    "PDF Presenter artık PDF'lerin yanı sıra PowerPoint, OpenDocument ve Keynote sunumlarını da doğrudan içe aktarıyor. Nodus bunları yüklü bir PowerPoint, Keynote veya LibreOffice uygulaması aracılığıyla yerel olarak dönüştürür, format desteklediğinde konuşmacı notlarını korur ve orijinal dosyaya dokunmadan bırakır.",
    "Nodus'tan çıkmadan macOS'ta ana pencereyi kapatır ve uygulamayı yeniden açarsanız, etkinleştirildiğinde hem pencere hem de her zaman üstte olan Nodi arkadaşı artık doğru şekilde geri yüklenir.",
  ],
  "2.5.3": [
    "PDF Presenter çok daha sağlamdır: açıklama araçları güvenilir bir şekilde yanıt verir, kısayolları ve canlı yeniden boyutlandırmayı destekler; sunum yapan kişi modu ise bir veya daha fazla ekranda ve telefonun uzaktan kumandasından daha iyi çalışır. Ayrıca konuşmacı notlarını TXT olarak içe ve dışa aktarabilir ve YouTube videolarını serbestçe yeniden boyutlandırabilirsiniz.",
    "OCR Çalışma Alanı artık \"Yeni OCR\"ı \"Kütüphane\"den ayırıyor, başlığa veya kopyalanmış içeriğe göre arama yapıyor ve sağlayıcıya göre birden fazla sayfayı paralel olarak işleyebiliyor. Bir sayfayı veya belgeyi yeniden işlemek başka bir model seçmenizi sağlar ve daha net bir ilerleme gösterir; yerel modeller istikrar için hâlâ tek seferde bir sayfada çalışıyor.",
    "Nodus Protect artık tutarlı kontrol boyutları kullanıyor ve görsel düzenlemeyi geliştiriyor: siyah çubuk bir kaydırıcıyla ayarlanır ve kalınlığı, bulanıklık boyutu ve yoğunluğu önizlemede anında güncellenir.",
    "Ayarlar'da artık özel bir \"Güncellemeler ve yenilikler\" bölümü var. Gizlilik, GDPR ve Lisanslar artık harici Markdown'ı başka bir dilde göstermek yerine yerelleştirilmiş içerik ve standart belgeye bağlantıyla Nodus'ta açılıyor.",
    "Yapay zeka ayarları artık model seçimini yerel ve sesli hizmetlerden daha net bir şekilde ayırıyor, gelişmiş seçicileri hizalıyor ve Öğretim gizlilik bildirimi kontrastını iyileştiriyor. Favori modelleriniz artık global bir tercih ve kasalar arasında geçiş yaptığınızda da mevcut olmaya devam ediyor.",
    "Çalışmanın artık güvenli ve tutarlı bir silme akışı var: Birden fazla not veya materyal seçin, bunları çöp kutusuna taşıyın ve bunların fikirlerinin, eklemelerinin, kanıtlarının ve bağlantılarının da kaldırılması gerekip gerekmediğine karar verin. Diğer kaynaklarla paylaşılan fikirler korunur, AI işleri artık silinen içeriği yeniden canlandıramaz ve bireysel fikirler de ayrıntılı görünümlerinden silinebilir.",
    "Paylaşılan materyaller ve not tablolarındaki başlıklar artık ortalanmış ve hizalanmış olup, geniş listelerin okunması daha kolay hale getirilmiştir.",
    "ChatGPT artık OpenAI'nin güvenli MCP tüneli aracılığıyla Nodus'a bağlanabiliyor. Rehberli bir asistan, resmi istemciyi kurar ve doğrular, kimlik bilgilerini korur, izinleri ve hataları somut adımlarla açıklar ve bağlantı noktalarını açmadan veya kitaplığınızı yayınlamadan bağlanır; arayüzü de ışık temasında tamamen okunabilir.",
    "Veritabanları, birden fazla özellikte, satır başına veya sütunun tamamı için tam çoğunluk değerini hesaplayan karşılaştırma sütunları ekler. AI metin ve görüntü sütunları kendi modellerini kullanabilir ve uzun süredir devam eden işler, görünümleri değiştirdiğinizde daha net hatalar ve yeniden denemelerle ilerlemeyi korur.",
    "Nodi sohbet mesajları artık metin olarak seçilebiliyor. Her yanıtın kendi kopyala düğmesi vardır ve başlık, ileti dizisinin tamamını kopyalayabilir.",
    "Yerel Kokoro anlatımı artık İspanya ve Latin Amerika İspanyolcası için sesler içeriyor; uyarlanmış normalleştirme ve telaffuz ile tarihler, sayılar ve düz yazılar cihazınızdan ayrılmadan doğal görünsün.",
    "Öğretim kasası artık BETA durumunu açıkça gösteriyor ve boş not defteri bir kez daha birinci not defterini oluşturmak için doğru eylemi sunuyor.",
  ],
  "2.5.2": [
    "Dosyaları içe aktarmak daha doğrudandır: sistem seçici, arada hiçbir mod olmadan anında açılır. Mikrofonla kayıt öncesi bildirim (kaydedilebilecek kişileri uyarmanın gerçekten önemli olduğu yer) artık bunu bir kez kabul etmenize, kabul edip bu cihazda göstermeyi durdurmanıza veya reddetmenize olanak tanıyor.",
    "\"Tablo... zaten mevcut\" durumunda kasalar arasında geçiş yapılmasının başarısız olmasına neden olan bir hata düzeltildi. Farklı geçiş numaralandırmasıyla daha önceki bir yapı tarafından oluşturulan veritabanları, artık kasanın açılmasını engellemek yerine, verilerinizi koruyarak kendilerini iyileştirir.",
  ],
  "2.5.0": [
    "Araçlar'da Yenilik: OCR Workspace, taranan PDF'leri ve görüntüleri herhangi bir görüntü özellikli modelle (yerel veya bulut) metne dönüştürür ve belge başına bir OCR kitaplığı tutar. Markdown'ı temiz bir şekilde yeniden oluşturur, orijinale dokunmadan bırakır ve sonucu dışa aktarır.",
    "PDF Presenter Araçlara katılıyor: herhangi bir PDF'yi sunum yapan kişi görünümü, konuşmacı notları, canlı açıklama araçları, slayt başına YouTube videoları ve telefon uzaktan kumandası ile slaytlar halinde sunun. Kütüphanesi, kopyaları klasörler ve aramalarla birlikte tutar; orijinaline asla dokunulmaz.",
    "Eğitimciler için yeni bir Öğretim kasası: Çalışma modunun en iyi özelliklerini kendi aksanıyla yeniden kullanarak kursları, zaman çizelgesini, takvimi, materyalleri ve sınıf kayıtlarını düzenleyin ve yapay zeka destekli sınavlar ve değerlendirme listeleri ekleyin. Başlamak için bir demo ve rehberli bir eğitimle birlikte gelir.",
    "Öğretim not defteri, kurallar ve değerlendirme listelerinden oluşan bir değerlendirme planından alınan notları hesaplar: öğrenci gruplarını yönetin, sınavlardan ve değerlendirme listelerinden sütunlar oluşturun, sonuçların dağılımını analiz edin ve bir kayıt sayfasını, bireysel raporları, CSV ve XLSX'i dışa aktarın. Öğrenci adları asla yapay zekaya gönderilmez; bunların yerine bir kod gelir.",
    "MCP sunucusu büyüyor: Öğretme modu için yeni salt okunur araçlar, veritabanlarına satır ve hücre yazma ve her istemcinin yalnızca ilgili araçları görebilmesi için kasa tipi geçiş. Öğrenciler her zaman bir kodla tanımlanır, asla isimleriyle değil.",
    "Yeni eklentiler kategorisi: Nodus'un Microsoft Word ve LibreOffice Writer için yardımcı pilotları doğrudan kelime işlemcinizin içinde çalışır; bölme, imlecinizi takip eder, paragrafı analiz eder, yazdıklarınızı kitaplığınızla ilişkilendirir ve yapay zeka taslağıyla alıntılanan metni ekler. Word yardımcı pilotu artık dipnotlar, seçim üzerine oluşturma (yeniden yazma, genişletme veya karşı koyma) ve alıntı yapılabilir pasaj araması ekliyor. Bunları Ayarlar'dan yüklediğinizde bağlantı kendini yapılandırır.",
    "Verileriniz hakkında daha fazla şeffaflık: Nodus, bilgilerin işlendiği yerlerde gizlilik bildirimlerini gösterir, bir gizlilik politikası ve üçüncü taraf bildirimleri sunar ve lisans uyumluluğu önlemleri ekler. Tüm hassas işlemler yerel kalır.",
    "Artık ChatGPT (Codex) veya GitHub Copilot aboneliğinizi kullandıkça öde API anahtarı yerine yapay zeka sağlayıcısı olarak kullanabilirsiniz. Bunları Ayarlar → Sağlayıcılar bölümünde ayarlayın; Nodus, bir model abonelik kotanızı doldurduğunda sizi uyarır.",
    "Fikir çıkarma, yerel ve ücretsiz katmanlı modellerde daha güvenilirdir: Boş sonuçlar döndüren yalnızca vizyona sahip modeller artık net bir bildirimle analizin dışında bırakılır ve derin ve hafif taramalar, kısmi verileri depolamak yerine eyleme geçirilebilir bir hatayla başarısız olur.",
    "Nodus'un yol haritası, her bir girişimin (planlanan, devam eden veya sevk edilen) durumuyla birlikte sinematik bir biçimde sunulan yeni bir görünüme kavuşuyor; böylece uygulamanın nereye gittiğini bir bakışta görebilirsiniz.",
    "Nodus daha hızlı ve daha sağlamdır: performans denetimi birçok işlemi önemli ölçüde hızlandırır (metin iyileştirme, okuma yolu ve galeriler), ana pencerenin donmasını önler ve aynı profilde iki örneğin açılmasını reddeder; yedeklemeler ve makineler arası senkronizasyon artık atomik olarak geri yükleniyor ve arızaları çok daha iyi tolere ediyor.",
    "Study, sohbetini daha da keskinleştiriyor: içerik erişimi iyileştirildi, böylece yanıtlar kasanızdakilerden yararlanıyor, çeşitli çeviriler düzeltiliyor ve başlık kontrolleri düzeltiliyor.",
    "Study and Teaching'deki materyalleri yönetmek daha sorunsuzdur: sürükleyip bırakarak yükleyin, yeniden adlandırın veya silin ve geliştirilmiş PDF görüntüleyicinin keyfini çıkarın. Nodus ayrıca bir yapay zeka modeline herhangi bir materyal göndermeden önce açık onay ister ve zaman çizelgesi kontrolleri kendi yuvalarının içinde kalır.",
    "Akademik demo kasası, kendi külliyatınızı yüklemeden önce Nodus'un literatürü nasıl ilişkilendirdiğini keşfetmek için daha zengin bir bilgi grafiği (daha fazla fikir, tema ve bağlantı) sunar.",
    "Nodi'nin sohbeti artık tıpkı araştırma görevlisi gibi yanıtlarının arkasındaki derlem kaynaklarını belirtiyor, böylece her iddiayı kütüphanenize kadar takip edebilirsiniz.",
    "Nodi, ışık temalı görünümünü parlatıyor: panellerindeki kaydırma çubukları yeniden doğru şekilde işleniyor.",
  ],
  "2.4.0": [
    "Nodi'nin seçebileceğiniz yeni bir görünümü var: klasik maskotu koruyun veya şık bir küreye (bir takımyıldızı tutan cam küre) geçin; seçiminiz tüm uygulama boyunca sizi takip eder. Nodi ayrıca doğrudan radyal menüsünden not alabileceğiniz hızlı Markdown notları da kazanır.",
    "Nodi her yerde daha istikrarlı davranıyor: Yüzen katman artık uygulamalar arasında titreşmiyor veya onu sürükleyip tıkladığınızda ekranın kenarlarında sorunsuz bir şekilde geri dönüyor, kontrolleri aktif kasanın rengine uyum sağlıyor ve küre eğitimde mükemmel bir şekilde ortalanıyor.",
    "Nodus Araç Seti, ilk dönüştürücüsü olan Nodus Convert ile yeni Araçlar bölümü olarak geliyor: dosyaları kendi bilgisayarınızda teker teker veya toplu olarak dönüştürün ve işleyin. Belgeler (PDF, DOCX, EPUB, Markdown, HTML ve metin), PDF yardımcı programları (birleştirme, bölme, döndürme, yeniden sıralama, görüntüleri çıkarma ve meta verileri düzenleme), aranabilir PDF içeren hafif OCR, görüntüler (HEIC, yeniden boyutlandırma ve sıkıştırma dahil) ve metin yardımcı programları. Her şey yerel ve deterministiktir; orijinal dosya hiçbir zaman değiştirilmez.",
    "Nodus Convert büyümeye devam ediyor: PDF'yi görüntülere dönüştürün, sıkıştırın ve gri tonlamaya dönüştürün, sayfa numaraları, filigranlar ve kırpma kenar boşlukları ekleyin; görüntüler için yeni kırpma, döndürme, çevirme ve filigran seçenekleri; ve toplu işler artık tek bir ZIP'te paketlenmiş olarak teslim ediliyor.",
    "Nodus Koruması geliyor: PDF'leri ve görüntüleri birleştirin, verileri düzeltin veya bulanıklaştırın, kırpın, döndürün ve düzleştirin, yedi filigran deseni ve bir yasal altbilgi ekleyin ve gizli metin veya katmanlar olmadan rasterleştirilmiş kopyaları dışa aktarın. Diskteki veya kasadaki dosyaları kullanabilir, Korumalı Kopyalar kitaplığına kaydedebilir ve IDprotector ile uyumlu IDPS v1 izlenebilir işaretleri oluşturabilir veya doğrulayabilir. Tüm belge işlemleri yereldir.",
    "Nodus arayüzünün tamamı artık yedinci küresel dil olan İtalyanca olarak da mevcut. Gezinmeyi, ayarları, eğitimleri, kurtarmayı, çalışma zamanı mesajlarını, her kasanın kelime dağarcığını, sürüm notlarını ve Nodus Korumayı kapsar; ayrı AI istem dili ayarı değişmedi.",
    "Çeşitli arayüz ayrıntıları iyileştirildi: Kasa rozeti, hareketli rayın altında kaymak yerine başlığın ortasında kalıyor, arama yükleme çarkı artık doğru şekilde dönüyor ve ışık temalı yüzeyler ve geçersiz kılmalar düzeltildi.",
    "Yenilikler modu artık her değişikliği kendi alanı için bir simgeyle (kasa, MCP sunucusu, Nodi, diller veya araçlar) sunuyor ve değişiklikleri kategoriye göre gruplandırıyor, böylece en fazla güncellemeye sahip alanlar ilk önce görünecek şekilde sıralanıyor.",
    "Study artık kursları, konuları ve ders programlarını akademik yıla göre (örneğin, 2024/2025) düzenliyor. Yıl kalıtsaldır - onu bir kursa ayarlayın ve konuları onu benimser veya çok yıllı bir derece için ders başına ayarlayın - böylece her Eylül ayında yeniden öğretilen bir kurs, bir zaman çizelgesini başka bir akademik yıla kopyalamak için bir kısayolla, bunların üzerine yazmak yerine geçen yılın materyallerini ve zaman çizelgesini saklar.",
    "Çalışmanın yapay zekası daha güvenilir: Bir model ilişkiler için biraz farklı ifadeler kullandığında çıkarmalar artık sessizce atılmıyor ve kısmi veriler olarak saklanmak yerine kesik yanıtlar algılanıyor.",
    "MCP sunucusu tam bir denetimden geçti: her kasa türünde birleşik, sayfalara ayrılmış bir araç yüzeyi (şecere ve birincil kaynak olayları ve arşiv, yazılı veritabanı sorguları ve filtreleri ve çalışma soru bankası) artı üç sessiz hata modu düzeltildi; böylece indekslenmemiş bir derleme, anahtarlanmış bir kasa veya arızalı bir yapay zeka sağlayıcısı artık müşteriyi yanıltmak yerine net bir şekilde rapor veriyor.",
    "Hızlı dil seçici artık Almanca ve her iki Portekizce çeşidini (Avrupa ve Brezilya, ayrı ayrı yazılmış, takma ad olmadan) sunuyor; böylece fikirleriniz, raporlarınız ve sorularınız Nodus'u okuduğunuz dilde oluşturulur; Türkçe tekrar MCP üzerinden çalışıyor, çeşitli arayüz çevirileri ve İngilizce geri dönüş düzeltildi.",
    "Şecere, verilerinize daha sadıktır: GEDCOM içe ve dışa aktarımı, artık evlat edinilen bir çocuğu, programlar arasındaki gidiş-dönüşte doğmuş bir çocuğa dönüştürmüyor ve sosyal ilişkiler ağı artık anonim noktalar yerine her kişinin adını gösteriyor.",
    "Veritabanları modu, filtreler, sıralamalar ve dışa aktarma için diğer herhangi bir sütun gibi davranan görsel tariflerden (işlemler, istatistikler, eğer/o zaman renklerle, birleştirilmiş metin) oluşturulan formül sütunlarıyla betaya doğru ilerliyor; CSV içe aktarımı önemli ölçüde daha hızlıdır, toplu ek eşleştirme daha akıllıdır ve resim ekleri küçük resimler kullanır.",
  ],
  "2.3.8": [
    "Nodus artık tamamen Fransızca, Almanca, Avrupa Portekizcesi ve Brezilya Portekizcesi dillerinde mevcut. Her arayüz kendi kelime dağarcığını korur, aynı zamanda sınıflandırmaları, akrabalıkları ve iyileşmeyi de kapsar ve bir çevirinin eksik olması durumunda güvenli bir şekilde İngilizceye geri döner.",
    "Kasa kurulum sihirbazı artık yerel ve bulut sağlayıcılar genelinde mevcut yapay zeka ve yerleştirme modellerini otomatik olarak keşfediyor. Sonuçları iki net aranabilir seçicide birleştirir, çevrimdışı sağlayıcıları tolere eder ve yerleşik modeli yalnızca kurulum tamamlandığında indirir.",
    "Nodi'nin radyal kontrolleri artık eşit şekilde dengede kalıyor, üst köşelerde tıklanabilir kalıyor ve veda sırasında görünür kalıyor. Bağlam menüsü, yakın eylemi güvenilir bir şekilde korur ve etkileşimler, yanlışlıkla açılmayı veya kapatılmayı önler.",
    "Nodus simgesi artık uygulama açık da olsa kapalı da olsa aynı kompakt, stilize \"N\"yi koruyor. Birlikte verilen simge ve dinamik değişkenler aynı geometriyi paylaşarak macOS'un çıktıktan sonra büyük boyutlu bir işaret göstermesini önler.",
  ],
  "2.3.7": [
    "Soy ağacı artık daha doğrudan ve anlamlı: Dolaşmak için sürükleyin, tek tıklamayla yan dosyayı açın ve çift tıklamayla kişiyi ortalayın. Dallar, her iki ebeveyn için seçilen renkleri harmanlıyor ve odak kişinin soyundan gelenleri altın rengiyle vurguluyor; Başlangıçtaki aile ve sosyal ilişkiler de artık ayırt edilmektedir.",
    "Şecere zaman çizelgesi ve haritası artık çoklu seçim filtreleri, daha net kartlar, küçük resimler ve bir kişi tıklandığında tam dosya erişimi sunuyor. Titreme ve katmanlama sorunları ortadan kalktı, harita görünen noktalara uyuyor ve kredi bağlantıları tarayıcıda güvenle açılıyor.",
    "Şecere arşivi artık giriş oluşturma işlemini iyi organize edilmiş tek bir modal haline getiriyor, her türlü ek türünü kabul ediyor ve Zotero içe aktarmalarını destekliyor. Kişi dosyaları ayrıca kasanın her yerinde aranabilecek isteğe bağlı bir ulusal tanımlayıcıyı da içerir.",
    "Çalışma materyalleri artık indirilebilir, fareyle üzerine gelindiğinde her eylemin adı gösterilebilir ve atanmış kurslar ve konular içinde doğru şekilde görüntülenebilir. Nodi, sohbet ve AI araçları; görsellerin, PDF'lerin ve diğer dosyaların indekslenmiş içeriğini kullanabilir.",
    "Çalışma artık öğrenme odaklı Derin Araştırmayı içeriyor ve akademik kasalarla aynı grafik ve fikir motorunu, tasarımı ve yetenekleri yeniden kullanırken her kasanın içeriğini izole ediyor. Zaman çizelgesi adları okunabilir durumda kalır ve seçici artık emojiyi kopyalamaz.",
    "Akademik, Şecere, Çalışma ve Veritabanları kasası oluşturma sihirbazları artık yerel veya bulut tabanlı ayrı yapay zeka ve yerleştirme modelleri seçmenize ve gerektiğinde yerel bir model indirmenize olanak tanıyor.",
    "Nodi düşünürken kasılır ve uzuvlarını döndürür, gözlerini kapatır ve sorunsuz bir şekilde normal duruşuna döner. Ayrıca tam ekran boyunca sürüklenebilir ve içerik menüsünden, kozmetik öğelerini açıklayan animasyonlu bir veda ile çıkarılabilir.",
    "Arayüz artık kenar çubuğunu yeniden boyutlandırırken etkin kasa rengini koruyor, oluşturma kartlarına tutarlı bir boyut veriyor ve açık renkli yüzeyleri, düğmeleri, arama alanlarını ve açılır menüleri düzeltiyor. Yenilikler simgeleri aynı zamanda fareyle üzerine gelindiğinde gruplarını da tanımlar.",
    "Nodus artık başlangıçta sinematik bir güncelleme kontrolü gerçekleştirerek güncel olup olmadığınızı, yeni bir sürümün mevcut olup olmadığını veya bir hata oluşup oluşmadığını rapor ediyor. İndirme ilerlemesini gösterir ve Yenilikler modeliyle çakışmadan yükleme ve yeniden başlatmayı destekler.",
  ],
  "2.3.6": [
    "Odak kişi değiştiğinde akrabalık artık tamamen yeniden hesaplanıyor: eşler, ebeveynler, çocuklar, kardeşler, kayınvalideler, karma aileler, herhangi bir dereceden kuzenler ve nesiller arası ilişkiler, genişletilmiş ağaçlarda bile kesin etiketlerini alıyor. Nodi ve asistanı da bu hesaplanan ilişkileri anlıyor.",
    "Kişi dosyası artık Biyografi ve İlişkiler ile tutarlı bölümlerde İsim varyantlarını, Akrabalığı, Yaşam olaylarını, Yerleri, Belgeleri, Kanıtları ve Notları sunuyor. Çeşitler, etkinlikler ve yerler, aynı boyutlu düğmelere sahip temiz modeller aracılığıyla eklenir.",
    "Yenilenen Nodus simgesi artık soğuk uygulama başlatma sırasında da, etkin kasa yüklenmeden önce korunuyor.",
    "Yenilikler modu artık yüklü ana sürümün tam geçmişini (örneğin her 2.x sürümünü) İngilizce veya İspanyolca olarak gösteriyor. Her tarihsel değişiklik aynı zamanda kasa simgesini ve rengini veya uygulamanın tamamını etkilediğinde genel göstergeyi de içerir.",
  ],
  "2.3.5": [
    "Genişletilmiş dallar artık birbirine karışmıyor: amcalar, teyzeler ve onların eşleri, ebeveyn çiftinin merkezde olduğu ve her neslin tutarlı bir şekilde hizalandığı, karşılık gelen baba veya anne bloğunun içinde kalıyor.",
    "Yatay ağaç çizgileri artık yalnızca nesiller arasındaki boş alan üzerinden yönlendiriliyor. İsimler, akrabalık etiketleri ve tarihler de koruyucu bir arka plana sahiptir, böylece hem aydınlık hem de karanlık modda okunabilir kalırlar.",
    "Ağaç artık aksandan etkilenmeyen eşleştirmeyle adlar, tarihler ve akrabalık etiketleri arasında arama yapılmasını içeriyor. Aile bağlamını korumak için ağacın geri kalanı soluk bir durumda görünürken eşleşmeler vurgulanır.",
  ],
  "2.3.4": [
    "Ağaç artık aile birimlerini ayrı tutarak baba ve anne tarafından büyükanne ve büyükbaba hatlarının yanlış bir şekilde birleştirilmesini önlüyor. Ana ve baba dalları varsayılan olarak mavi ve kırmızıyı kullanır, iki ana rengini seçmenize ve alt dalları ton farklılıklarıyla ayırt etmenize olanak tanır.",
    "Artık her kişi, ebeveynler, kardeşler, amcalar ve teyzeler, kuzenler, yeğenler ve yeğenler, büyükanne ve büyükbabalar, büyük büyükanne ve büyükbabalar, büyük büyük büyükanne ve büyükbabalar ve bunların soyundan gelen eşdeğerleri dahil olmak üzere, ağacın odak kişisine göre bir akrabalık etiketi gösteriyor. Odak değiştiğinde etiketler yeniden hesaplanır ve ayrıca Nodi ve asistan bağlamına dahil edilir.",
    "Aile ve sosyal ilişkiler artık daha temiz bir arayüzü paylaşıyor: her bölüm kendi kalıcı listesini koruyor ve ekleme veya düzenleme kipini açan bir düğme sağlıyor. Seçiciler, aramayı, birden fazla kişiyi desteklemeyi ve sosyal ilişkileri içerir ve tek bir işlemde bir veya daha fazla önceden tanımlanmış türü seçmenize olanak tanır.",
    "Çeşitli arayüz ayrıntıları iyileştirildi: Nodus markası, kenar çubuğu gizlendiğinde kenar boşluğunu koruyor, listedeki ilk kişi artık kırpılmıyor, açılır menüler, arama simgesi ve metni çakışmadan modların üzerinde görünüyor ve destek başlığı artık PayPal düğmesini kopyalamıyor.",
  ],
  "2.3.3": [
    "Aile ilişkileri artık bir kişi dosyasından veya net bir seçiciyle doğrudan ağaçtan oluşturulabiliyor: ebeveyn, çocuk, kardeş veya partner. Bir çocuk eklerken hem bilinen ebeveynleri hem de yalnızca birini belirtebilirsiniz.",
    "Ağaç kenar çubuğu artık seçilen kişiyle ilgili her ilişkiyi görünür tutuyor; böylece onu düzenleyebilir, tersine çevirebilir veya silebilirsiniz. Ayrıca belgelemeniz gereken geçmiş vakaları engellemeden kronolojik olarak olası olmayan tarihler hakkında da uyarıda bulunur.",
    "Ağaç artık ataları varsayılan olarak en üste yerleştiriyor ve isteğe bağlı olarak yönünü tersine çevirebiliyor. Ebeveyn, çocuk, kardeş ve iş ortağı düzeni ve bağlayıcılar, mevcut ilişkiler uyumlu tutulurken düzeltildi.",
    "Yenilikler modu artık her değişikliği görsel olarak tanımlıyor: genel değişiklikler nötr bir simge kullanırken, kasaya özgü değişiklikler karşılık gelen rengi ve simgeyi hem açık hem de karanlık modda gösterir.",
  ],
  "2.3.2": [
    "Nodus'un önceden kaydedilmiş bazı AI API anahtarlarını okumasını engelleyen ve bunların Ayarlar'dan kaybolmasına neden olan bir sorun düzeltildi. Anahtarlar silinmemişti: Nodus bunları güvenli bir şekilde kurtarır ve korumalı çalışma alanı yedeklemesine yeniden dahil eder.",
    "Nodus artık her çalışma alanı dizinini oluşturmak için kullanılan modeli yeniden algılıyor. Eklemeleriniz örneğin OpenRouter aracılığıyla BGE-M3 ile oluşturulduysa, herhangi bir vektör silinmeden veya yeniden indekslenmeden bu model yeniden seçilir.",
    "Geçişten önce korunan favori modeller ve göreve özel seçimler de kurtarılır. Temel veya gelişmiş mod ve yerleştirme modeli yine her çalışma alanına ait olup, bir çalışma alanının diğerinin üzerine yazmasını önler.",
  ],
  "2.3.1": [
    "Nodus'un önceden kaydedilmiş bazı AI API anahtarlarını okumasını engelleyen ve bunların Ayarlar'dan kaybolmasına neden olan bir sorun düzeltildi. Anahtarlar silinmemişti: Bu sürüm onları güvenli bir şekilde kurtarır, önceki şifrelenmiş kopyalarını korur ve onları tekrar korumalı çalışma alanı yedeklemesine dahil eder.",
    "macOS'ta Keychain, kurtarma sırasında izin isteyebilir. İsteğin Nodus'a ait olup olmadığını kontrol edin ve \"Her Zaman İzin Ver\"i seçin; reddettiyseniz Ayarlar → Sağlayıcılar'dan tekrar deneyin.",
  ],
  "2.3.0": [
    "Ders çalışma kasası ileriye doğru büyük bir adım atıyor: kurslar ve konular, klasörler ve notlar, açıklama eklenebilir materyaller, transkript içeren kayıtlar, zaman çizelgesi, takvim, soru bankası, testler, bilgi kartları, incelemeler, ilerleme, bilgi grafiği ve kaynağa dayalı sohbet.",
    "Zotero entegrasyonu daha da derinleşiyor: kasalar grup kitaplıklarını kullanabilir ve kurslar veya materyaller arasından bir öğe arayabilir ve ekini Nodus'a aktarmayı veya onu Zotero'da açan bir bağlantıyı tutmayı seçebilir.",
    "Groq ve Cerebras, sağlayıcı desteklediğinde model keşfiyle yapay zeka sağlayıcılarına katılıyor. Temel ve gelişmiş kurulum artık modlar arasında geçiş yapmadan önce onay istiyor, böylece yanlışlıkla tamamlanmamış model yapılandırmalarının önüne geçiliyor.",
    "Yerel modellerin kullanımı daha kolaydır: farklı görevler için entegre modelleri indirin, seçin ve kaldırın; bir model ilk önce bir motor gerektirdiğinde, Nodus indirmeyi başlatmadan önce onu otomatik olarak yükler.",
    "Nodi'nin başrolde olduğu yeni sinematik temel kılavuz; kasaları, sağlayıcıları, modelleri, yerleştirmeleri ve konuşmayı açıklıyor. Nodi sonunda tanıtılır, tur boyunca daha sakin kalır ve artık canlı yoldaşla çakışmaz.",
    "Yeni bir eksiksiz kurtarma sistemi, şifrelenmiş anlık görüntülerdeki her kasayı, belgeyi, ayarı, geçmişi, dosyayı ve anahtarı güvenli bir klasörde otomatik olarak korur. Google Drive, Dropbox, iCloud ve benzeri hizmetler tarafından senkronize edilen klasörlerle uyumlu, önceki kurulumlar için bir kurtarma anahtarı ve geçiş asistanı içerir.",
    "Akademik, Şecere, Veritabanları ve Çalışma demoları hiçbir bölümün boş başlamayacak şekilde genişletildi: daha sonra keşfedip kaldırabileceğiniz klasörler, notlar, materyaller, konuşmalar, raporlar ve bağlantılı örnekler içeriyor.",
    "Nodi artık başka bir yere tıkladığınızda menüsünü, sohbetini ve panellerini doğru şekilde kapatıyor. Kayan deneyim ve eğitim animasyonları da iyileştirildi ve uygulama simgesi artık uygulamadan çıktıktan sonra etkin kasa ve tema görünümünü koruyor.",
    "Kenar çubuğu gezinmesi artık daha tutarlı geliyor: Nodus markası, menü yeniden boyutlandırılırken ortalanmış durumda kalıyor ve başlığın tamamı onu gösterebiliyor veya gizleyebiliyor.",
    "Yenilikler panelinde artık Nodi'nin kutlandığı sinematik bir sunum, açık ve karanlık modda açıkça görülebilen sürümler ve değişikliklerin yanı sıra açık kaynak projesini PayPal aracılığıyla desteklemek için isteğe bağlı bir bölüm var.",
  ],
  "2.2.0": [
    "Nodus'un yeni maskotu Nodi ile tanışın: sağ altta süzülen, size eşlik eden küçük bir ışık düğümü. Pencerenin etrafında sürükleyin ve Ayarlar → Arayüz bölümünden açın veya kapatın.",
    "Menüsünü açmak için Nodi'ye tıklayın: Nodus'u ve kurulumunuzu bilen bir yapay zeka ile sohbet, bir bildirim merkezi (okunmamış öğeleri kırmızı nokta ve kaldırılmış el ile işaretler) ve hızlı yardım. Nodi, kasa moduna (akademik, şecere, veritabanları) uyacak şekilde kıyafeti bile değiştirir; sade Nodi'yi tercih ederseniz kapatabilirsiniz.",
    "İsterseniz Nodi küçük, kayan bir masaüstü penceresinde yaşayabilir, tam ekranda bile her zaman diğer uygulamalarınızın üstünde yer alabilir, böylece uygulamaları değiştirmeden her zaman elinizin altında olur.",
  ],
  "2.1.1": [
    "Her sağlayıcı ve her yapay zeka görevi için seçtiğiniz modeller, tıpkı API anahtarlarınızın zaten olduğu gibi artık tüm kasalarınız arasında paylaşılıyor. Bunları bir kez kurduğunuzda her kasada hazır olurlar.",
    "Kasalar anahtarları ve modelleri paylaştığından \"API anahtarlarını başka bir kasadan yükle\" istemini kaldırdık; artık buna gerek yoktu.",
  ],
  "2.1.0": [
    "Nodus, Veritabanları modunu sunar: kasanızın içinde Notion tarzı bir veritabanı yöneticisi. Birçok sütun türüne (metin, sayı, seçim, tarih, ilişki, toplama, resim…) sahip tablolar oluşturun, filtreler ve sıralamayla verileri çeşitli görünümlerde düzenleyin ve her şeyi doğrudan kılavuzda düzenleyin. İhtiyacınız olduğunda CSV'yi içe ve dışa aktarın.",
    "Yapay zeka sütunları: Yapay zekanın satırın geri kalanından bir sütunun tamamını metinle (özetler, sınıflandırmalar, çeviriler) veya oluşturulan görüntülerle doldurmasına izin verin. Yerleşik bir sohbet, tablonuzdaki verilerle ilgili soruları yanıtlar.",
    "Dürüst istatistiksel analiz: Yapay zeka, gerçek sütunlarınız (korelasyonlar, ki-kare, ANOVA, regresyon) üzerinden doğru analizleri önerir ve uygulama bunları yerel grafiklerle (ısı haritaları, dağılım grafikleri ve kutu grafikleri) belirleyici bir şekilde hesaplar. Yapay zeka planları; motor hiçbir uydurma sayı olmadan hesaplama yapar.",
    "Şecere Arşivi, düzenlenebilir veritabanı tarzı bir ızgara olarak yeniden oluşturuldu: her hücreyi satır içi düzenleyin, belgeleri aynı anda birkaç klasörde dosyalayın ve bunları akıllı arama ve özellik filtreleriyle tamamlanan 190'dan fazla miras belge türünden oluşan bir sınıflandırmayla sınıflandırın.",
  ],
  "2.0.2": [
    "Arşiv, her belgede bir \"Kaynak\" alanı kazanır: geldiği yeri kaydedin (arşiv veya veri deposu, alıntı veya URL). Bu, iyi bir soybilimsel alıntının omurgasıdır ve belgenin geri kalanı gibi yedeklerinizle birlikte seyahat eder.",
  ],
  "2.0.1": [
    "Kasa değiştirici artık her kasanın türünü (Akademik, Şecere…) gösteren bir rozet gösteriyor ve “Etkin” etiketi ile “Yükle” düğmesi nihayet aynı tipografiyi paylaşıyor.",
    "Kişi dosyasında, sosyal ilişkilerin düzenleme ve silme düğmeleri artık simgeler haline geldi ve portre \"Çerçeveyi ayarla\" paneli dışarıdan bir tıklamayla kapanıyor ve artık yanlış hizalanmıyor.",
    "Yenilikler penceresi düzeltildi: Artık güncellemeden sonra doğru şekilde görünüyor ve kaçırdıysanız 2.0.0 değişikliklerini kurtarıyor.",
  ],
  "2.0.0": [
    "Nodus kasa türlerini tanıtıyor: Artık her kasada hangi bölümlerin gösterileceğini ve yapay zeka asistanının kişiliğini ayarlayan bir mod var. Bu sürüm, \"Akademik\" ve \"Şecere\" olmak üzere iki mod sunar ve bir sonraki modların önizlemesini sunar: Çalışma, Birincil Kaynaklar ve Veritabanları.",
    "Yeni Şecere modu: Kişi dosyaları, aile ağacı, zaman çizelgesi, kanıt arşivi ve gerçek bir harita ile aile geçmişini birincil kaynaklardan yeniden oluşturun. Asistan bir şecere uzmanı gibi hareket eder ve şecere kanıt standardını takip ederek delillerden akrabalık önerir.",
    "Sosyal ilişkiler: akrabalıktan bağımsız, arkadaşlıklar, himaye, istihdam, rekabet ve yazışmalar için ikinci bir ağ - sosyal ve prosopografik tarihçinin malzemesi.",
    "Deep Research şecere öğrenir: gömülü indekslenmiş arşiv ve kütüphane üzerinden bir aile geçmişi raporu oluşturur. Başlık artık etkin kasanın modunu vurgu renginde gösteriyor.",
    "Çoklu kasa yedeklemeleri: Otomatik şifreli yedekleme sistemi artık nesiller boyu rotasyonla tüm kasalarınızı kapsıyor.",
  ],
  "1.8.0": [
    "LibreOffice Writer (Linux, macOS ve Windows) için yeni yazma yardımcı pilotu: Makroyu Ayarlar → Yardımcı pilot yazma (LibreOffice) bölümünden yükleyin, Writer'da çalıştırın; yardımcı pilot bölmesi paragrafı analiz etmek ve yapay zeka taslağıyla alıntılanan metni eklemek için imlecinizi takip eder. Bağlantı kendini yapılandırır.",
    "Nodus Linux'a geliyor: Artık her sürüm .deb ve AppImage yükleyicilerini gönderiyor ve uygulama, Wayland'deki sistem imleç temasını devralıyor.",
    "Bilgilendirme dilleri artık Fransızca ve Türkçe'yi de içeriyor: fikirler, Derin Araştırma raporları ve atölye taslakları da bu dillerde oluşturulabiliyor. Verbatim alıntıları her zaman kaynak dili korur.",
    "Düzeltildi: İlk taramadan sonra eklenen yerel PDF'ler, sonsuza kadar \"metin yok\" olarak işaretlenmek yerine senkronizasyon sırasında tekrar alınır.",
    "Bu sürüm, projenin ilk harici katkısını içerir: LibreOffice yardımcı pilotu, Linux paketleri ve Oğuz Karayemiş'in (@oguzkarayemis) çalışmalarından geliştirilen yeni diller. Teşekkür ederim!",
  ],
  "1.7.5": [
    "Küçük bir bağlam penceresine sahip yerel modeller (LM Studio / Ollama) artık araştırma asistanında başarısız olmuyor: uygulama artık bağlamı modelin penceresine sığdırıyor, böylece her zaman yanıt verebiliyor.",
    "Yerel modellerden yapılan alıntılar artık dahili fikir kimliği yerine düzgün bir şekilde \"Yazar, Yıl\" olarak işleniyor.",
    "Kurulum sihirbazı artık koleksiyonları genişletilebilir bir ağaç olarak gösteriyor; böylece bir koleksiyon çok büyük olduğunda belirli alt koleksiyonları izleyebilirsiniz.",
  ],
  "1.7.4": [
    "Immersion'da, tıpkı Deep Research'te olduğu gibi, ızgara ve liste görünümleri içeren yeni bir galerinin yanı sıra kendi iletişim kutusu olan bir \"Yeni daldırma\" düğmesi bulunur.",
    "Onaylayarak birden fazla öğeyi aynı anda silmek için Derin Araştırma ve Daldırma'da çoklu seçim yapın.",
    "Yeni \"Çevir\" düğmesi: Bir raporun yapay zeka çevirisini oluşturun veya herhangi bir dile aktarın. Her çeviri yeniden okumak, yeniden oluşturmak veya silmek için kaydedilir.",
    "Her güncellemeden sonra en son değişiklikleri ve düzeltmeleri içeren bu yenilikler penceresini göreceksiniz.",
  ],
  "1.7.3": [
    "Derin Araştırma ve Immersion'da anlatım sesi oluşturulurken arayüz artık donmuyor.",
    "\"Sharvard\" sesi düzeltildi: artık bir erkek sesi olarak görünüyor, motorun gerçekte gösterdiği de bu.",
  ],
};

// 5.1.5 intentionally ships the exact same What's New copy as 5.1.4.
RELEASE_NOTES_TR["5.1.5"] = RELEASE_NOTES_TR["5.1.4"];

// 5.2.1 intentionally ships the exact same What's New copy as 5.2.0.
RELEASE_NOTES_TR["5.2.1"] = RELEASE_NOTES_TR["5.2.0"];

// 5.4.1 intentionally ships the exact same What's New copy as 5.4.0.
RELEASE_NOTES_TR["5.4.1"] = RELEASE_NOTES_TR["5.4.0"];

RELEASE_NOTES_TR["5.18.1"] = RELEASE_5_18_1_HIGHLIGHTS.map(row => row["tr"]);
RELEASE_NOTES_TR["5.19.0"] = RELEASE_5_19_0_HIGHLIGHTS.map(row => row["tr"]);
RELEASE_NOTES_TR["5.19.1"] = RELEASE_5_19_1_HIGHLIGHTS.map(row => row["tr"]);
RELEASE_NOTES_TR["5.20.0"] = RELEASE_5_20_0_HIGHLIGHTS.map(row => row["tr"]);
RELEASE_NOTES_TR["5.20.1"] = RELEASE_5_20_1_HIGHLIGHTS.map(row => row["tr"]);
RELEASE_NOTES_TR["5.21.0"] = RELEASE_5_21_0_HIGHLIGHTS.map(row => row["tr"]);
RELEASE_NOTES_TR["5.22.0"] = RELEASE_5_22_0_HIGHLIGHTS.map(row => row["tr"]);
