export const languages={de:'Deutsch',en:'English',fr:'Français',es:'Español',it:'Italiano',ja:'日本語'};
const columns=['fr','es','it','ja'];
// These are the browser controls. Game dialogue, quest text and names come from the IPA.
const rows=`
Full screen|Plein écran|Pantalla completa|Schermo intero|全画面
Exit full screen|Quitter le plein écran|Salir de pantalla completa|Esci da schermo intero|全画面を終了
Close|Fermer|Cerrar|Chiudi|閉じる
Quantity|Quantité|Cantidad|Quantità|数量
Swap in|Remplacer|Sustituir|Sostituisci|交代
Release|Relâcher|Liberar|Libera|逃がす
Permanently release this Arkadion?|Relâcher définitivement cet Arkadion ?|¿Liberar este arkadion definitivamente?|Liberare definitivamente questo Arkadion?|このモンスターを逃がしますか？
Music|Musique|Música|Musica|音楽
Capture challenge|Défi de capture|Desafío de captura|Sfida di cattura|捕獲チャレンジ
Claim reward|Recevoir la récompense|Recoger recompensa|Ritira ricompensa|報酬を受け取る
Choose a neighboring waypoint on the map.|Choisissez un point voisin sur la carte.|Elige un punto cercano en el mapa.|Scegli un punto vicino sulla mappa.|地図上で隣の地点を選んでください。
Choose an adjacent room to move.|Choisissez une salle voisine pour avancer.|Elige una sala contigua para avanzar.|Scegli una stanza adiacente per avanzare.|隣の部屋を選んで進んでください。
Sound effects|Effets sonores|Efectos de sonido|Effetti sonori|効果音
The destination slot changed. Reopen save selection.|La sauvegarde a changé. Rouvrez la liste.|La partida ha cambiado. Vuelve a abrir la lista.|Il salvataggio è cambiato. Riapri l’elenco.|セーブデータが変更されました。もう一度選択してください。
Restore a backup|Restaurer une sauvegarde|Restaurar una copia|Ripristina una copia|バックアップを復元
Save slot|Emplacement|Partida|Salvataggio|セーブ
occupied|occupé|ocupada|occupato|使用中
Destination slot|Emplacement de destination|Partida de destino|Salvataggio di destinazione|復元先
Restore backup|Restaurer la copie|Restaurar copia|Ripristina copia|復元する
Replace this save slot with the backup?|Remplacer cette sauvegarde par la copie ?|¿Sustituir esta partida por la copia?|Sostituire questo salvataggio con la copia?|このセーブをバックアップで上書きしますか？
The save is too large.|La sauvegarde est trop volumineuse.|La partida es demasiado grande.|Il salvataggio è troppo grande.|セーブファイルが大きすぎます。
IPA exceeds 256 MiB.|L’IPA dépasse 256 Mio.|La IPA supera los 256 MiB.|L’IPA supera i 256 MiB.|IPAが256 MiBを超えています。
Checking IPA…|Vérification de l’IPA…|Comprobando la IPA…|Verifica dell’IPA…|IPAを確認中…
Reading maps, abilities and quest scripts…|Lecture des cartes, compétences et quêtes…|Leyendo mapas, habilidades y misiones…|Lettura di mappe, abilità e missioni…|マップ・技・クエストを読み込み中…
The IPA could not be cached for the next launch.|Impossible de conserver l’IPA pour le prochain lancement.|No se ha podido guardar la IPA para la próxima vez.|Impossibile conservare l’IPA per il prossimo avvio.|次の起動用にIPAを保存できませんでした。
Choose the Hunter Island 2.02 IPA from your device.|Sélectionnez l’IPA Hunter Island 2.02 sur votre appareil.|Selecciona la IPA de Hunter Island 2.02 en tu dispositivo.|Seleziona l’IPA di Hunter Island 2.02 sul dispositivo.|端末からHunter Island 2.02のIPAを選んでください。
Select a save slot|Choisir une sauvegarde|Elige una partida|Scegli un salvataggio|セーブデータを選択
Quests|Quêtes|Misiones|Missioni|クエスト
Check save|Vérifier la sauvegarde|Revisar partida|Verifica salvataggio|セーブを確認
New game|Nouvelle partie|Nueva partida|Nuova partita|はじめから
Continue|Continuer|Continuar|Continua|続ける
Begin|Commencer|Empezar|Inizia|開始
Permanently replace this save slot with a new game?|Écraser définitivement cette sauvegarde avec une nouvelle partie ?|¿Sobrescribir esta partida para empezar una nueva?|Sovrascrivere definitivamente questo salvataggio con una nuova partita?|このセーブを新しいゲームで上書きしますか？
Change IPA|Changer d’IPA|Cambiar IPA|Cambia IPA|IPAを切り替える
The base game in your browser|Le jeu original dans votre navigateur|El juego base en tu navegador|Il gioco base nel browser|ブラウザで本編をプレイ
Choose your Hunter Island 2.02 IPA. Artwork, music and save games stay on this device.|Choisissez votre IPA Hunter Island 2.02. Images, musique et sauvegardes restent sur cet appareil.|Elige tu IPA de Hunter Island 2.02. Las imágenes, la música y las partidas se quedan en este dispositivo.|Scegli la tua IPA di Hunter Island 2.02. Immagini, musica e salvataggi rimangono sul dispositivo.|Hunter Island 2.02のIPAを選んでください。画像・音楽・セーブはこの端末に保存されます。
Remember the IPA for next time|Conserver l’IPA pour la prochaine fois|Recordar la IPA para la próxima vez|Ricorda l’IPA per il prossimo avvio|次回のためにIPAを保存
Choose IPA|Choisir une IPA|Seleccionar IPA|Scegli IPA|IPAを選ぶ
Open remembered IPA|Ouvrir l’IPA conservée|Abrir IPA guardada|Apri l’IPA salvata|保存済みIPAを開く
Forget cached IPA|Supprimer l’IPA conservée|Olvidar IPA guardada|Dimentica l’IPA salvata|保存済みIPAを削除
Quest journal|Journal de quêtes|Diario de misiones|Diario missioni|クエスト手帳
Abandon quest|Abandonner la quête|Abandonar misión|Abbandona missione|クエストを破棄
No active quests.|Aucune quête en cours.|No hay misiones activas.|Nessuna missione attiva.|進行中のクエストはありません。
Completed|Terminées|Completadas|Completate|完了
Party and inventory|Équipe et inventaire|Equipo e inventario|Squadra e inventario|パーティ・持ち物
Party|Équipe|Equipo|Squadra|パーティ
Bank|Réserve|Depósito|Deposito|預かり所
slot|place|puesto|posto|番
Move up|Avancer|Adelantar|Avanza|前へ
Bench|Mettre en réserve|Al depósito|Al deposito|預ける
Add|Ajouter|Añadir|Aggiungi|追加
Inventory|Inventaire|Inventario|Inventario|持ち物
silver|argent|plata|argento|銀
gold|or|oro|oro|金
Equipped|Équipé|Equipado|Equipaggiato|装備中
Equip|Équiper|Equipar|Equipaggia|装備
Totems|Totems|Tótems|Totem|トーテム
Game menu|Menu du jeu|Menú del juego|Menu di gioco|ゲームメニュー
Monsterpedia|Bestiaire|Bestiario|Bestiario|モンスター図鑑
Island map|Carte de l’île|Mapa de la isla|Mappa dell’isola|島の地図
Export save|Exporter la sauvegarde|Exportar partida|Esporta salvataggio|セーブを書き出す
Return to title|Revenir au titre|Volver al título|Torna al titolo|タイトルに戻る
Enable sound|Activer le son|Activar sonido|Attiva audio|音声オン
Mute sound|Couper le son|Silenciar|Disattiva audio|音声オフ
Journal|Journal|Diario|Diario|手帳
Menu|Menu|Menú|Menu|メニュー
Choose a waypoint|Choisir un point de passage|Elegir un punto de viaje|Scegli un punto di viaggio|転移先を選択
Floor|Étage|Planta|Piano|階
Search Arkadions|Chercher un Arkadion|Buscar arkadiones|Cerca Arkadion|モンスターを検索
Collected|Collection|Colección|Collezione|収集済み
All|Tous|Todos|Tutti|すべて
Filter collection|Filtrer la collection|Filtrar colección|Filtra collezione|図鑑フィルター
collected|obtenus|obtenidos|raccolti|収集済み
Element|Élément|Elemento|Elemento|属性
Highest level reached|Niveau maximal atteint|Mayor nivel alcanzado|Livello massimo raggiunto|最高レベル
Evolves at level|Évolue au niveau|Evoluciona al nivel|Si evolve al livello|進化レベル
Abilities|Compétences|Habilidades|Abilità|技
No matching entries.|Aucun résultat.|Sin resultados.|Nessun risultato.|該当する項目がありません。
Previous|Précédent|Anterior|Precedente|前へ
Next|Suivant|Siguiente|Successivo|次へ
Choose destination|Choisir une destination|Elegir destino|Scegli destinazione|目的地を選択
Destination|Destination|Destino|Destinazione|目的地
Island map with towns and dungeons|Carte de l’île, villes et donjons|Mapa de la isla con ciudades y mazmorras|Mappa dell’isola con città e sotterranei|街とダンジョンを示す島の地図
Follow route|Suivre l’itinéraire|Seguir ruta|Segui percorso|経路を表示
road segments|tronçons|tramos|tratti|区間
Enter dungeon|Entrer dans le donjon|Entrar en la mazmorra|Entra nel sotterraneo|ダンジョンに入る
Tavern|Taverne|Taberna|Taverna|酒場
Castle|Château|Castillo|Castello|城
Outpost|Avant-poste|Puesto avanzado|Avamposto|拠点
House|Maison|Casa|Casa|民家
Story|Histoire|Historia|Storia|物語
East|Est|Este|Est|東
West|Ouest|Oeste|Ovest|西
South|Sud|Sur|Sud|南
North|Nord|Norte|Nord|北
Leave town|Quitter la ville|Salir de la ciudad|Lascia la città|街を出る
World map|Carte du monde|Mapa del mundo|Mappa del mondo|ワールドマップ
Enter|Entrer|Entrar|Entra|入る
Roads and neighboring locations|Routes et lieux voisins|Caminos y lugares cercanos|Strade e luoghi vicini|道と周辺の地点
Use passage|Prendre le passage|Usar paso|Usa il passaggio|通路を使う
Use waypoint|Utiliser le point de passage|Usar punto de viaje|Usa punto di viaggio|転移する
Open chest|Ouvrir le coffre|Abrir cofre|Apri forziere|宝箱を開ける
Room|Salle|Sala|Stanza|部屋
Explored rooms and passages|Salles et passages explorés|Salas y pasajes explorados|Stanze e passaggi esplorati|探索した部屋と通路
Turn in|Valider|Entregar|Consegna|報告
Accept|Accepter|Aceptar|Accetta|受注
There are no quests available here.|Aucune quête disponible ici.|No hay misiones disponibles aquí.|Qui non ci sono missioni disponibili.|現在受注できるクエストはありません。
Captured families|Familles capturées|Familias capturadas|Famiglie catturate|捕獲した系統
Side quests|Quêtes secondaires|Misiones secundarias|Missioni secondarie|サブクエスト
Rank test|Épreuve de rang|Prueba de rango|Prova di grado|昇級試験
Visit another town to unlock a destination.|Visitez une autre ville pour débloquer une destination.|Visita otra ciudad para desbloquear un destino.|Visita un’altra città per sbloccare una destinazione.|別の街を訪れると行き先が増えます。
Claim tournament prize|Recevoir le prix du tournoi|Recoger premio del torneo|Ritira il premio del torneo|大会の賞品を受け取る
The next round opens on|Prochaine manche le|La siguiente ronda empieza el|Il prossimo turno inizia il|次の試合の開始日時
Tournament|Tournoi|Torneo|Torneo|大会
Answer|Répondre|Responder|Rispondi|回答
Missing ingredients|Ingrédients manquants|Faltan ingredientes|Ingredienti mancanti|素材不足
Recipe required|Recette requise|Hace falta la receta|Ricetta richiesta|レシピが必要
missing|manquant|falta|mancante|不足
Fuse|Fusionner|Fusionar|Fondi|合成
No recipes discovered yet.|Aucune recette découverte.|Aún no se han descubierto recetas.|Nessuna ricetta scoperta.|まだレシピがありません。
Return to town|Revenir en ville|Volver a la ciudad|Torna in città|街に戻る
Back|Retour|Atrás|Indietro|戻る
Hunter|Chasseur|Cazador|Cacciatore|男性ハンター
Huntress|Chasseuse|Cazadora|Cacciatrice|女性ハンター
Yes|Oui|Sí|Sì|はい
No|Non|No|No|いいえ
Your Arkadions|Vos Arkadions|Tus arkadiones|I tuoi Arkadion|味方モンスター
Hatching|Éclosion|Eclosión|Schiusa|孵化
Treasure|Trésor|Tesoro|Tesoro|宝物
Keep|Garder|Conservar|Tieni|仲間にする
Recipient|Destinataire|Destinatario|Destinatario|対象
Feed|Nourrir|Alimentar|Nutri|強化に使う
Sell|Vendre|Vender|Vendi|売る
Stop|Arrêter|Detener|Ferma|止める
Fever|Fièvre|Fiebre|Febbre|フィーバー
Take all|Tout prendre|Recoger todo|Prendi tutto|すべて受け取る
Fusion|Fusion|Fusión|Fusione|合成
Gravestone|Pierre tombale|Lápida|Lapide|墓石
Shop|Boutique|Tienda|Negozio|店
Challenges|Défis|Desafíos|Sfide|チャレンジ
Town warp|Voyage entre villes|Viajar a otra ciudad|Viaggio tra città|街へ転移
Tournament arena|Arène du tournoi|Arena del torneo|Arena del torneo|闘技場
Bazaar|Bazar|Bazar|Bazar|バザー
Entrance|Entrée|Entrada|Ingresso|入口
Visit|Visiter|Visitar|Visita|訪問
Opponents|Adversaires|Rivales|Avversari|敵
Taking action|Tour de|Turno de|Turno di|行動中
Reserves|Réserves|Reservas|Riserve|控え
Delay turn|Retarder le tour|Retrasar turno|Ritarda turno|待機
Try to retreat|Tenter la fuite|Intentar huir|Tenta la fuga|逃走を試みる
Capture|Capturer|Capturar|Cattura|捕獲
Use ability|Utiliser la compétence|Usar habilidad|Usa abilità|技を使う
Ability|Compétence|Habilidad|Abilità|技
Target|Cible|Objetivo|Bersaglio|対象
Gold|Or|Oro|Oro|金
Silver|Argent|Plata|Argento|銀
Bronze|Bronze|Bronce|Bronzo|銅
Capture card|Carte de capture|Carta de captura|Carta cattura|捕獲カード
in inventory|en inventaire|en inventario|in inventario|所持
Enemy turn|Tour adverse|Turno rival|Turno avversario|敵のターン
Battle|Combat|Combate|Battaglia|戦闘
Victory|Victoire|Victoria|Vittoria|勝利
Defeat|Défaite|Derrota|Sconfitta|敗北
Escaped|En fuite|Huida|Fuga riuscita|逃走成功
Battle ended|Combat terminé|Fin del combate|Battaglia terminata|戦闘終了
Draw|Égalité|Empate|Pareggio|引き分け
Captured|Capturé|Capturado|Catturato|捕獲成功
Capture failed|Capture manquée|Captura fallida|Cattura fallita|捕獲失敗
Retreat failed|Fuite manquée|Huida fallida|Fuga fallita|逃走失敗
Experience|Expérience|Experiencia|Esperienza|経験値
Recent actions|Actions récentes|Acciones recientes|Azioni recenti|行動履歴
Turn order|Ordre des tours|Orden de turnos|Ordine dei turni|行動順
No capture targets|Aucune cible à capturer|No hay objetivos capturables|Nessun bersaglio catturabile|捕獲できる対象がいません
Your Arkadions are waiting.|Vos Arkadions attendent.|Tus arkadiones esperan.|I tuoi Arkadion sono in attesa.|味方は待機しています。
Battle event|Événement de combat|Evento de combate|Evento di battaglia|戦闘イベント
Automatic turn|Tour automatique|Turno automático|Turno automatico|自動行動
HP|PV|PS|PV|HP
Sleep|Sommeil|Sueño|Sonno|睡眠
Poison|Poison|Veneno|Veleno|毒
Haste|Hâte|Prisa|Rapidità|加速
Guardian|Gardien|Guardián|Guardiano|ガード
captured|capturé|capturado|catturato|捕獲
Healing|Soin|Curación|Cura|回復
uses|utilise|usa|usa|使用
Miss|Raté|Fallo|Mancato|ミス
defeated|vaincu|derrotado|sconfitto|撃破
Summon spirit|Invoquer un esprit|Invocar espíritu|Evoca spirito|精霊を召喚
Energy|Énergie|Energía|Energia|エネルギー
No reserves|Aucune réserve|Sin reservas|Nessuna riserva|控えなし
Summoned this trip|Invoqué pendant ce voyage|Invocado en este viaje|Evocato in questo viaggio|今回の旅で召喚済み
`.trim().split('\n');
const translations=new Map(rows.map(line=>{const [key,...text]=line.split('|');return [key,text];}));
export function translate(lang,de,en){
  if(lang==='de')return de;
  if(lang==='en')return en;
  const phrase=translations.get(en.trim())?.[columns.indexOf(lang)];
  return phrase ? phrase+(en.endsWith(' ')?' ':'') : en;
}
