# Herkunft des Pakets

Die Browserengine ist eine JavaScript-Neuimplementierung für Hunter Island 2.02. Die Module unter `lib/` basieren auf dem lokalen Hunter-Island-Browserprojekt. Dessen Import-, Zeit-, Ziel- und Kampffunktionen wurden in diese eigenständige Anwendung übernommen und um Kampagnenverhalten ergänzt. Kartenrenderer, Skriptausführung, Spielfortschritt, Benutzeroberfläche und Starter liegen im vorliegenden Paket. Der lokale HTTP-Server verwendet die Python-Standardbibliothek. Die Anwendung lädt im Betrieb keine externen Bibliotheken.

Der Titel und die Originalinhalte von Hunter Island gehören ihren jeweiligen Rechteinhabern. Spielprogramm, IPA, Übersetzungsdateien, Illustrationen, Tonaufnahmen, extrahierte Ressourcen und Spielstände werden vom Paketbau ausgeschlossen. Du stellst die IPA lokal bereit. Die Browserengine liest die unterstützte ARMv7-Version zur Identifizierung der Version und der zugehörigen Ressourcen. Die Spielregeln werden im Browser ausgeführt.

Im zugrunde liegenden lokalen Browserprojekt war keine allgemeine Open-Source-Lizenz für dessen Programmcode angegeben. Dieses Paket trifft keine neue Lizenzvergabe für diesen Code oder für das Originalspiel. Es enthält keine touchHLE-, HyperHLE- oder anderen Emulatorbibliotheken und benötigt zur Laufzeit keine separat installierte Emulatorumgebung.
