import collections
import re
import struct
import unicodedata

from jar_files import read_files_with_text

LARGEST_FILE = 600000
MOST_TEXT = 5e6
CLASS_FILE = b"\xca\xfe\xba\xbe"
WORDS = {
    "en": "the you your and are with this have will can not press play level score new continue exit back select sound"
    " settings help high lives next loading please enter time all from when must use move key keys game over more yes"
    " off high start resume menu paused quit about instructions want",
    "de": "der die das und sie nicht spiel ist mit ein eine den dem auf fur von zu zum oder wird wenn sich werden kann"
    " konnen drucken taste weiter zuruck beenden hilfe neues punkte neu ja nein ende spielen einstellungen anleitung"
    " aus auswahlen ihre dein deine wahle fortsetzen laden gewonnen verloren hauptmenu runde musst alle",
    "es": "los las una con para que por juego jugar nivel puntos volver salir ayuda pulsa tu usted mas sonido opciones"
    " siguiente continuar nueva nuevo puntuacion estas esta este pero cuando tienes debes teclas tecla reiniciar vidas"
    " ganado perdido fin partida si seguro quieres cargando el sus al cada muy hasta anterior",
    "fr": "les des vous une pour avec dans est jeu niveau jouer votre sur pas ou au aux ce cette appuyez touche touches"
    " quitter retour aide partie suivant oui non nouveau nouvelle meilleurs vos plus son scores commencer reprendre"
    " chargement etes voulez perdu gagne regles tous toutes sont avez pouvez chaque",
    "it": "il che gli una per gioco con livello punti sei della delle dei del non premi tasto esci indietro aiuto nuova"
    " partita suono opzioni continua punteggio questo sono hai vuoi gioca vite caricamento successivo tutti quando devi"
    " ogni alla nel piu vinto perso istruzioni impostazioni si tuo tua usa",
    "pt": "voce nao uma para com jogo nivel jogar pontos seu sua sair voltar ajuda som sim novo nova continuar"
    " pontuacao pressione tecla teclas dos das os mais opcoes menu vidas ganhou perdeu quando pode deve cada em ao aos"
    " esta este fase recorde iniciar carregando instrucoes",
    "pl": "sie nie gra jest na poziom punkty graj gry wyjscie pomoc nowa dalej wstecz dzwiek tak masz aby przez twoj"
    " twoja nacisnij wybierz wynik koniec lub jak oraz czy ustawienia grze klawisz do ze",
    "tr": "bir oyun ve icin puan yeni seviye cikis geri yardim ses evet hayir devam sen oyna secenekler bu ile tusu"
    " basin tusuna kazandin olarak yukleniyor ayarlar en cok daha ana",
    "id": "yang anda permainan untuk dan dengan tidak keluar kembali mulai tekan bantuan suara ya lagi baru nilai dari"
    " ini akan pilih",
    "vi": "cua ban choi khong va duoc nguoi thoat tiep tuc diem moi phim huong dan am thanh nhan tro lai trong cac mot"
    " de",
    "cs": "hra na se je nebo uroven body konec zpet napoveda nova zvuk ano pokracovat hry pro si jsi hrat vyber"
    " stisknete klavesu jste jako tlacitko nastaveni kdyz ktere aby",
    "hu": "jatek az hogy egy es nem pont kilepes vissza segitseg uj hang igen folytatas jatekos szint nyomj gomb"
    " gombot ha vagy meg kell pontszam beallitasok",
    "nl": "het een van spel niet met je zijn op voor druk toets terug afsluiten hulp nieuw geluid ja nee doorgaan"
    " niveau aan uit als wordt kan naar deze instellingen spelen alle",
}
LANGUAGES_WITH_WORD = collections.Counter(word for words in WORDS.values() for word in set(words.split()))
LANGUAGE_OF_WORD = {
    word: language for language, words in WORDS.items() for word in words.split() if LANGUAGES_WITH_WORD[word] == 1
}
WORDS_IN_OTHER_SCRIPTS = {
    "ru": "игра игры игру уровень меню выход нажмите очки очков для что чтобы это вы новая продолжить помощь назад звук"
    " если ваш все или настройки",
    "zh": "游戏 遊戲 开始 開始 返回 继续 繼續 音乐 音樂 按键 按鍵 退出 帮助 设置 关于 可以 确定 选择 选擇 我们 你的 一个",
    "ja": "ゲーム スタート です ます ください する から",
    "ko": "게임 시작 메뉴 종료 합니다 습니다 도움말 계속",
}
UNICODE = ("utf8", "utf-16-be")
CHINESE = (*UNICODE, "gb18030")
RUSSIAN = (*UNICODE, "utf-16-le", "cp1251", "koi8-r", "iso8859-5")
SHORTEST_IN_ONE_BYTE_LETTERS = 4
MENU_WORDS = {
    "ru": "продолжить настройки управление помощь уровень загрузка вернуться правила рекорды начать нажмите громкость",
    "en": "continue settings controls options loading instructions resume select player",
}
ALPHABETS = {
    "ru": ("абвгдежзийклмнопрстуфхцчшщъыьэюя", "абвгдеёжзийклмнопрстуфхцчшщъыьэюя"),
    "en": ("abcdefghijklmnopqrstuvwxyz",),
}
RUN_OF_TEXT = re.compile(r"[A-Za-zÀ-ÖØ-öø-žẠ-ỹ ,.;:!?¡¿'’\"()/%+*#&\d\n\r\t-]{8,}")
IDENTIFIER = re.compile(r"[\w/$;<>()\[.-]*")
SINGLE_WORD = re.compile(r"[A-Za-zÀ-ž]{2,}")


def encodings(language, word):
    if language == "zh":
        return CHINESE
    return RUSSIAN if language == "ru" and len(word) >= SHORTEST_IN_ONE_BYTE_LETTERS else UNICODE


ENCODED_WORDS = [
    (
        language,
        word,
        {
            written.encode(encoding)
            for written in (word, word.capitalize(), word.upper())
            for encoding in encodings(language, word)
        },
    )
    for language, words in WORDS_IN_OTHER_SCRIPTS.items()
    for word in words.split()
]


def steps_between(codes):
    return bytes((following - code) & 255 for code, following in zip(codes, codes[1:]))


ENCODED_MENU_WORDS = [
    (language, word, steps)
    for language, words in MENU_WORDS.items()
    for word in words.split()
    for steps in {steps_between([alphabet.index(letter) for letter in word]) for alphabet in ALPHABETS[language]}
]


def menu_words_in_any_alphabetic_encoding(content):
    one_byte_letters_or_two = [steps_between(codes) for codes in (content, content[::2], content[1::2])]
    return {
        (language, word)
        for language, word, steps in ENCODED_MENU_WORDS
        if any(steps in found for found in one_byte_letters_or_two)
    }


def fold(text):
    text = text.replace("ß", "ss").replace("ł", "l").replace("ı", "i").replace("đ", "d")
    return "".join(c for c in unicodedata.normalize("NFD", text) if not unicodedata.combining(c)).lower()


def texts_of_class(content):
    count = struct.unpack(">H", content[8:10])[0]
    position, index = 10, 1
    texts = []
    while index < count and position < len(content):
        tag = content[position]
        if tag == 1:
            length = struct.unpack(">H", content[position + 1 : position + 3])[0]
            text = content[position + 3 : position + 3 + length].decode("utf8", "replace")
            position += 3 + length
            if not IDENTIFIER.fullmatch(text) or SINGLE_WORD.fullmatch(text):
                texts.append(text)
        elif tag in (5, 6):
            position += 9
            index += 1
        else:
            position += {7: 3, 8: 3, 16: 3, 15: 4}.get(tag, 5)
        index += 1
    return "\n".join(texts)


def texts_in(content):
    if content[:4] == CLASS_FILE:
        yield texts_of_class(content)
        return
    if content.count(0) > len(content) * 0.3:
        is_misaligned = len(content) % 2 and content[:1] != b"\0"
        yield content[1 if is_misaligned else 0 :].decode("utf-16-be", "ignore")
        yield content[1:].decode("utf-16-be", "ignore")
    try:
        yield content.decode("utf8")
    except UnicodeDecodeError:
        yield content.decode("latin1")


def words_in_text(text):
    for run in RUN_OF_TEXT.findall(text):
        words = re.findall(r"[a-z]{2,}", fold(run))
        is_by_chance = sum(map(len, words)) < len(run) * 0.55
        if not is_by_chance:
            yield from (w for w in words if w in LANGUAGE_OF_WORD and (len(w) > 2 or len(run) >= 24))


def count_words(jar):
    counts = collections.Counter()
    kinds, menu_words = set(), set()
    for content in read_files_with_text(jar, LARGEST_FILE):
        menu_words |= menu_words_in_any_alphabetic_encoding(content)
        for language, word, encoded in ENCODED_WORDS:
            found = sum(content.count(written) for written in encoded)
            if found:
                counts[language] += min(found, 40)
                kinds.add((language, word))
    for content in read_files_with_text(jar, LARGEST_FILE, MOST_TEXT):
        for text in texts_in(content):
            for word in words_in_text(text):
                counts[LANGUAGE_OF_WORD[word]] += 1
                kinds.add((LANGUAGE_OF_WORD[word], word))
    different = collections.Counter(language for language, _word in kinds)
    result = {language: [count, different[language]] for language, count in counts.items() if count > 3}
    menu = [sum(language == wanted for language, _word in menu_words) for wanted in ("ru", "en")]
    return {**result, "menu": menu} if any(menu) else result
