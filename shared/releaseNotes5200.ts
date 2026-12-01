import type { CategorizedReleaseHighlight } from './releaseNotes';

// Final user-visible outcome since v5.19.1: Nodus for Zotero reads answers and papers
// aloud with the narration voices installed in Nodus. Plugin changes already shipped in
// the plugin-only releases 5.19.1.1 and 5.19.1.2 are not repeated here.
export const RELEASE_5_20_0_HIGHLIGHTS: CategorizedReleaseHighlight[] = [
  {
    "category": "new",
    "scope": "zotero",
    "es": "Nodus para Zotero lee las respuestas en voz alta con las voces de narración instaladas en Nodus. Cada respuesta tiene un botón Escuchar. El modelo, el idioma, la voz y la velocidad se eligen en los ajustes del plugin.",
    "en": "Nodus for Zotero reads answers aloud with the narration voices installed in Nodus. Each answer has a Listen button. Choose the model, language, voice and speed in the plugin settings.",
    "fr": "Nodus pour Zotero lit les réponses à voix haute avec les voix de narration installées dans Nodus. Chaque réponse a un bouton Écouter. Le modèle, la langue, la voix et la vitesse se choisissent dans les réglages du module.",
    "de": "Nodus für Zotero liest Antworten mit den in Nodus installierten Sprecherstimmen vor. Jede Antwort hat eine Schaltfläche Anhören. Modell, Sprache, Stimme und Tempo werden in den Plugin-Einstellungen gewählt.",
    "pt": "O Nodus para Zotero lê as respostas em voz alta com as vozes de narração instaladas no Nodus. Cada resposta tem um botão Ouvir. O modelo, o idioma, a voz e a velocidade escolhem-se nas definições do plugin.",
    "pt-BR": "O Nodus para Zotero lê as respostas em voz alta com as vozes de narração instaladas no Nodus. Cada resposta tem um botão Ouvir. O modelo, o idioma, a voz e a velocidade são escolhidos nas configurações do plugin.",
    "it": "Nodus per Zotero legge le risposte ad alta voce con le voci di narrazione installate in Nodus. Ogni risposta ha un pulsante Ascolta. Modello, lingua, voce e velocità si scelgono nelle impostazioni del plugin.",
    "tr": "Zotero için Nodus, yanıtları Nodus’ta yüklü anlatım sesleriyle sesli okur. Her yanıtta bir Dinle düğmesi var. Model, dil, ses ve hız eklenti ayarlarından seçilir.",
    "zh-CN": "Nodus for Zotero 可以用 Nodus 中已安装的旁白语音朗读回答。每条回答都有一个“收听”按钮。模型、语言、语音和语速在插件设置中选择。",
    "zh-TW": "Nodus for Zotero 可以用 Nodus 中已安裝的旁白語音朗讀回答。每則回答都有一個「收聽」按鈕。模型、語言、語音和語速在外掛設定中選擇。",
    "ja": "Nodus for Zotero は、Nodus にインストールされたナレーション音声で回答を読み上げます。各回答に「聞く」ボタンがあります。モデル、言語、音声、速度はプラグインの設定で選べます。",
    "ko": "Zotero용 Nodus는 Nodus에 설치된 내레이션 음성으로 답변을 소리 내어 읽습니다. 모든 답변에 듣기 버튼이 있습니다. 모델, 언어, 음성, 속도는 플러그인 설정에서 고릅니다."
  },
  {
    "category": "new",
    "scope": "zotero",
    "es": "El modo escucha lee un PDF en voz alta en el lector de Zotero. Lee el texto principal y se salta las notas, las cabeceras y las referencias. La frase que se lee queda resaltada, y un altavoz junto a cada párrafo sigue desde ahí.",
    "en": "Listen mode reads a PDF aloud in Zotero’s reader. It reads the body text and skips notes, headers and references. The sentence being read is highlighted, and a speaker next to each paragraph continues from there.",
    "fr": "Le mode écoute lit un PDF à voix haute dans le lecteur de Zotero. Il lit le texte principal et ignore les notes, les en-têtes et les références. La phrase lue est surlignée, et un haut-parleur à côté de chaque paragraphe reprend à partir de là.",
    "de": "Der Hörmodus liest ein PDF im Zotero-Reader vor. Er liest den Haupttext und überspringt Fußnoten, Kopfzeilen und Literaturangaben. Der gelesene Satz wird hervorgehoben, und ein Lautsprecher neben jedem Absatz liest von dort weiter.",
    "pt": "O modo de escuta lê um PDF em voz alta no leitor do Zotero. Lê o texto principal e salta as notas, os cabeçalhos e as referências. A frase lida fica realçada, e um altifalante junto a cada parágrafo continua a partir daí.",
    "pt-BR": "O modo de escuta lê um PDF em voz alta no leitor do Zotero. Ele lê o texto principal e pula as notas, os cabeçalhos e as referências. A frase lida fica destacada, e um alto-falante ao lado de cada parágrafo continua a partir dali.",
    "it": "La modalità ascolto legge un PDF ad alta voce nel lettore di Zotero. Legge il testo principale e salta note, intestazioni e riferimenti. La frase letta viene evidenziata, e un altoparlante accanto a ogni paragrafo riprende da lì.",
    "tr": "Dinleme modu, Zotero okuyucusunda bir PDF’yi sesli okur. Ana metni okur ve dipnotları, üst bilgileri ve kaynakçayı atlar. Okunan cümle vurgulanır ve her paragrafın yanındaki hoparlör oradan devam eder.",
    "zh-CN": "收听模式会在 Zotero 阅读器中朗读 PDF。它只读正文，跳过脚注、页眉和参考文献。正在朗读的句子会被高亮，每个段落旁的扬声器可以从该段继续朗读。",
    "zh-TW": "收聽模式會在 Zotero 閱讀器中朗讀 PDF。它只讀正文，略過註腳、頁首和參考文獻。正在朗讀的句子會被醒目標示，每個段落旁的喇叭可以從該段繼續朗讀。",
    "ja": "リスニングモードは Zotero のリーダーで PDF を読み上げます。本文だけを読み、脚注、ヘッダー、参考文献は飛ばします。読んでいる文がハイライトされ、各段落の横のスピーカーからその段落の続きを読めます。",
    "ko": "듣기 모드는 Zotero 리더에서 PDF를 소리 내어 읽습니다. 본문만 읽고 각주, 머리글, 참고문헌은 건너뜁니다. 읽고 있는 문장이 강조되고, 각 문단 옆의 스피커로 그 문단부터 이어서 읽을 수 있습니다."
  },
  {
    "category": "enhancement",
    "scope": "zotero",
    "es": "Si las voces no están disponibles, el plugin muestra los pasos para configurarlas. Enlaza la descarga de Nodus y abre los ajustes de narración en Nodus.",
    "en": "When voices are not available, the plugin shows the steps to set them up. It links to the Nodus download and opens the narration settings in Nodus.",
    "fr": "Quand les voix ne sont pas disponibles, le module montre les étapes pour les configurer. Il propose le téléchargement de Nodus et ouvre les réglages de narration dans Nodus.",
    "de": "Wenn keine Stimmen verfügbar sind, zeigt das Plugin die Schritte zur Einrichtung. Es verlinkt den Download von Nodus und öffnet die Vorlese-Einstellungen in Nodus.",
    "pt": "Quando as vozes não estão disponíveis, o plugin mostra os passos para as configurar. Liga à transferência do Nodus e abre as definições de narração no Nodus.",
    "pt-BR": "Quando as vozes não estão disponíveis, o plugin mostra os passos para configurá-las. Ele leva ao download do Nodus e abre as configurações de narração no Nodus.",
    "it": "Quando le voci non sono disponibili, il plugin mostra i passaggi per configurarle. Rimanda al download di Nodus e apre le impostazioni di narrazione in Nodus.",
    "tr": "Sesler kullanılamadığında eklenti kurulum adımlarını gösterir. Nodus indirme bağlantısını verir ve Nodus’ta anlatım ayarlarını açar.",
    "zh-CN": "语音无法使用时，插件会显示设置步骤。它提供 Nodus 的下载链接，并在 Nodus 中打开旁白设置。",
    "zh-TW": "語音無法使用時，外掛會顯示設定步驟。它提供 Nodus 的下載連結，並在 Nodus 中開啟旁白設定。",
    "ja": "音声が使えないときは、プラグインが設定の手順を表示します。Nodus のダウンロードへのリンクを示し、Nodus のナレーション設定を開きます。",
    "ko": "음성을 사용할 수 없을 때 플러그인이 설정 단계를 보여 줍니다. Nodus 다운로드 링크를 제공하고 Nodus의 내레이션 설정을 엽니다."
  },
  {
    "category": "enhancement",
    "scope": "zotero",
    "es": "Los ajustes del plugin se agrupan en secciones con una breve descripción. Conexión, chat, contexto del documento, búsqueda semántica, lectura en voz alta y subrayado van por separado.",
    "en": "The plugin settings are grouped in sections with a short description each. Connection, chat, document context, semantic search, reading aloud and highlighting are now separate.",
    "fr": "Les réglages du module sont regroupés en sections avec une courte description. Connexion, chat, contexte du document, recherche sémantique, lecture à voix haute et surlignage sont séparés.",
    "de": "Die Plugin-Einstellungen sind in Abschnitte mit einer kurzen Beschreibung gegliedert. Verbindung, Chat, Dokumentkontext, semantische Suche, Vorlesen und Markieren sind getrennt.",
    "pt": "As definições do plugin estão agrupadas em secções com uma breve descrição. Ligação, chat, contexto do documento, pesquisa semântica, leitura em voz alta e realce ficam separados.",
    "pt-BR": "As configurações do plugin estão agrupadas em seções com uma breve descrição. Conexão, chat, contexto do documento, busca semântica, leitura em voz alta e destaque ficam separados.",
    "it": "Le impostazioni del plugin sono raggruppate in sezioni con una breve descrizione. Connessione, chat, contesto del documento, ricerca semantica, lettura ad alta voce ed evidenziazione sono separate.",
    "tr": "Eklenti ayarları kısa açıklamaları olan bölümlerde toplandı. Bağlantı, sohbet, belge bağlamı, anlamsal arama, sesli okuma ve vurgulama ayrı bölümlerde.",
    "zh-CN": "插件设置按分区整理，每个分区都有简短说明。连接、聊天、文档上下文、语义搜索、朗读和高亮现在分开显示。",
    "zh-TW": "外掛設定依區段整理，每個區段都有簡短說明。連線、聊天、文件脈絡、語意搜尋、朗讀和標示現在分開顯示。",
    "ja": "プラグインの設定は、短い説明付きのセクションにまとめられました。接続、チャット、文書のコンテキスト、意味検索、読み上げ、ハイライトが分かれています。",
    "ko": "플러그인 설정이 짧은 설명이 있는 섹션으로 정리되었습니다. 연결, 채팅, 문서 맥락, 의미 검색, 소리 내어 읽기, 강조가 따로 나뉩니다."
  }
];
