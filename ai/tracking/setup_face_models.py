"""Download official OpenCV Zoo face models, verifying their Git LFS hashes."""
import hashlib
import json
from pathlib import Path
import urllib.request

ROOT = Path(__file__).resolve().parent / 'face_models'


def fetch(url):
    request = urllib.request.Request(url, headers={'User-Agent': 'customer-id-test'})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read()


def main():
    ROOT.mkdir(exist_ok=True)
    commit = json.loads(fetch('https://api.github.com/repos/opencv/opencv_zoo/commits/main'))['sha']
    records = []
    for group, name in [('face_detection_yunet', 'face_detection_yunet_2026may.onnx'),
                        ('face_recognition_sface', 'face_recognition_sface_2021dec.onnx')]:
        path = f'models/{group}/{name}'
        raw = f'https://raw.githubusercontent.com/opencv/opencv_zoo/{commit}/'
        pointer = fetch(raw + path).decode('utf-8')
        digest = next(line.split('sha256:')[1] for line in pointer.splitlines() if line.startswith('oid '))
        size = int(next(line.split()[1] for line in pointer.splitlines() if line.startswith('size ')))
        target = ROOT / name
        data = target.read_bytes() if target.exists() else b''
        if hashlib.sha256(data).hexdigest() != digest:
            url = f'https://media.githubusercontent.com/media/opencv/opencv_zoo/{commit}/{path}'
            print(f'Downloading {name}: {size/1024/1024:.1f} MB', flush=True)
            data = fetch(url)
            if len(data) != size or hashlib.sha256(data).hexdigest() != digest:
                raise RuntimeError(f'Checksum failed for {name}')
            target.write_bytes(data)
        (ROOT / f'{group}_LICENSE.txt').write_bytes(fetch(raw + f'models/{group}/LICENSE'))
        records.append(dict(file=name, sha256=digest, bytes=size, commit=commit))
    (ROOT / 'sources.json').write_text(json.dumps(records, indent=2), encoding='utf-8')
    print('Face models verified and ready.')


if __name__ == '__main__':
    main()
