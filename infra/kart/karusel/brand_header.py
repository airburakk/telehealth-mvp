"""Frozen 24 Dec V2 original logo crops; daily carousel only. No publication."""
from pathlib import Path
import hashlib
from PIL import Image

REF=Path(__file__).resolve().parent/'references'
DETAIL_HASH='01c56c5453ae9aadbf7614f2913b202e0cd590faac834fa9031d999dad4aa20e'
LOCKUP_HASH='051031fe1c65db73102ae5d7591479780b8a8d676a3bb3117c8160300118a927'
OLD_CLOSE_RGB='313a636611fbc2d665b6f38d2070d54ee3c5c15a141a89172196130bc07be54d'
NEW_CLOSE_RGB='ff29b39fd40c17a60045bf25fbdec1acf8f8a0faab6ca6436966195ab9dc66b8'

def _load(name, expected, size):
    p=REF/name
    if hashlib.sha256(p.read_bytes()).hexdigest()!=expected:
        raise ValueError('Original brand reference changed: '+name)
    with Image.open(p) as src:
        src.load()
        if src.mode!='RGB' or src.size!=size:
            raise ValueError('Invalid brand reference: '+name)
        return src.copy()

def apply(cards):
    # Caller MUST run old _closing_master() unchanged before this function.
    if set(cards)!=set(range(1,9)) or any(im.mode!='RGB' or im.size!=(1080,1350) for im in cards.values()):
        raise ValueError('Eight RGB carousel cards required')
    if hashlib.sha256(cards[8].tobytes()).hexdigest()!=OLD_CLOSE_RGB:
        raise ValueError('Original closing RGB master changed')
    detail=_load('approved-detail-header-v2.png',DETAIL_HASH,(1080,145))
    mark=_load('approved-logo-lockup-v2.png',LOCKUP_HASH,(505,71))
    result={n:im.copy() for n,im in cards.items()}
    for n in range(2,8): result[n].paste(detail,(0,0))
    result[1].paste(mark,(287,65))
    result[8].paste(mark,(287,115))
    if hashlib.sha256(result[8].tobytes()).hexdigest()!=NEW_CLOSE_RGB:
        raise ValueError('Branded closing RGB master changed')
    return result


def verify_branded(cards):
    detail=_load('approved-detail-header-v2.png',DETAIL_HASH,(1080,145))
    mark=_load('approved-logo-lockup-v2.png',LOCKUP_HASH,(505,71))
    for n in range(2,8):
        if cards[n].crop((0,0,1080,145)).tobytes()!=detail.tobytes():
            raise ValueError('Branded detail header changed')
    if cards[1].crop((287,65,792,136)).tobytes()!=mark.tobytes():
        raise ValueError('Branded cover lockup changed')
    if hashlib.sha256(cards[8].tobytes()).hexdigest()!=NEW_CLOSE_RGB:
        raise ValueError('Branded closing master changed')
