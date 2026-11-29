"""Convert Label Studio 'YOLO with Images' export to a YOLO11 train/val/test dataset.
V2: quarantine exact duplicate image files with conflicting annotations, without modifying source.

Usage on Windows (in an environment with PyYAML):
  python prepare_vnproducts_yolo.py "C:\\yolo_shelf\\labelstudio_export" "C:\\yolo_shelf\\dataset_vnproducts_ready"

Source expects images/, labels/, classes.txt. Does not modify source; refuses to overwrite destination.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import random
import shutil
from collections import Counter, defaultdict
from dataclasses import dataclass
from pathlib import Path

import yaml

IMAGE_EXTS = {'.jpg', '.jpeg', '.png', '.bmp', '.webp', '.tif', '.tiff'}


@dataclass
class Sample:
    image: Path
    label: Path | None
    classes: set[int]
    boxes: Counter
    sha: str
    rel: Path


def read_classes(path: Path) -> list[str]:
    if not path.is_file():
        raise FileNotFoundError(f"Khong tim thay {path}. Can file classes.txt tu export 'YOLO with Images'.")
    names = path.read_text(encoding='utf-8-sig').splitlines()
    if not names or any(not n.strip() for n in names):
        raise ValueError('classes.txt rong hoac co dong trong, khong the xac dinh class ID.')
    if len(set(names)) != len(names):
        print('CANH BAO: classes.txt co ten class trung nhau.')
    return names


def parse_labels(label: Path | None, nc: int) -> tuple[set[int], Counter]:
    classes: set[int] = set()
    boxes: Counter = Counter()
    if label is None:
        return classes, boxes
    for line_no, row in enumerate(label.read_text(encoding='utf-8-sig').splitlines(), 1):
        if not row.strip():
            continue
        fields = row.strip().split()
        if len(fields) != 5:
            raise ValueError(f'{label} dong {line_no}: phai co 5 cot class x y w h (khong phai segmentation/OBB).')
        try:
            cls = int(fields[0])
            x, y, w, h = map(float, fields[1:])
        except ValueError as e:
            raise ValueError(f'{label} dong {line_no}: gia tri khong hop le') from e
        if not 0 <= cls < nc:
            raise ValueError(f'{label} dong {line_no}: class ID {cls} vuot [0,{nc-1}]')
        if not (0 <= x <= 1 and 0 <= y <= 1 and 0 < w <= 1 and 0 < h <= 1):
            raise ValueError(f'{label} dong {line_no}: toa do bounding box khong hop le')
        if x-w/2 < -0.001 or x+w/2 > 1.001 or y-h/2 < -0.001 or y+h/2 > 1.001:
            raise ValueError(f'{label} dong {line_no}: bounding box nam ngoai anh')
        classes.add(cls)
        boxes[cls] += 1
    return classes, boxes


def find_source(path: Path) -> Path:
    if (path/'images').is_dir() and (path/'labels').is_dir() and (path/'classes.txt').exists():
        return path
    matches = [p for p in path.rglob('classes.txt') if (p.parent/'images').is_dir() and (p.parent/'labels').is_dir()]
    if len(matches) == 1:
        return matches[0].parent
    raise FileNotFoundError('Khong tim duoc bo ba images/, labels/, classes.txt trong thu muc export. Kiem tra file ZIP goc.')


def collect(src: Path, n_classes: int) -> tuple[list[Sample], int]:
    images_root = src/'images'
    labels_root = src/'labels'
    images = sorted(p for p in images_root.rglob('*') if p.is_file() and p.suffix.lower() in IMAGE_EXTS)
    if not images:
        raise ValueError('Thu muc images khong chua anh hop le.')
    records: list[Sample] = []
    missing = 0
    for image in images:
        rel = image.relative_to(images_root)
        label = (labels_root / rel).with_suffix('.txt')
        if not label.exists():
            # Label Studio typically uses flat names. Fallback only when unambiguous.
            possible = list(labels_root.rglob(rel.stem + '.txt'))
            label = possible[0] if len(possible) == 1 else None
            missing += int(label is None)
        cls, b = parse_labels(label, n_classes)
        with image.open('rb') as stream:
            dig = hashlib.sha256()
            while block := stream.read(1024 * 1024):
                dig.update(block)
        records.append(Sample(image, label, cls, b, dig.hexdigest(), rel))
    return records, missing


def normalized_annotations(sample: Sample):
    """Ignore label line order and insignificant numeric formatting."""
    if sample.label is None:
        return tuple()
    boxes = []
    for row in sample.label.read_text(encoding='utf-8-sig').splitlines():
        if row.strip():
            f = row.split()
            boxes.append((int(f[0]), *(round(float(v), 6) for v in f[1:])))
    return tuple(sorted(boxes))


def group_samples(records: list[Sample]):
    """Keep one copy of exact matches; quarantine contradictory exact duplicates."""
    grouped = defaultdict(list)
    for r in records:
        grouped[r.sha].append(r)
    groups = []
    conflicts = []
    identical_extra = 0
    for sha, members in grouped.items():
        canon = [normalized_annotations(m) for m in members]
        if any(x != canon[0] for x in canon[1:]):
            # Never guess which contradictory annotation is the correct one.
            conflicts.append((sha, members, canon))
            continue
        identical_extra += len(members) - 1
        representative = members[0]
        groups.append({'members': [representative], 'cls': set(representative.classes), 'n': 1})
    return groups, conflicts, identical_extra


def write_duplicate_report(dest: Path, conflicts, identical_extra: int, source_count: int, kept_count: int):
    path = dest / 'duplicate_conflicts.csv'
    with path.open('w', newline='', encoding='utf-8-sig') as f:
        writer = csv.writer(f)
        writer.writerow(['sha256', 'image_path', 'label_path', 'box_count', 'class_ids', 'normalized_boxes'])
        for sha, members, annotations in conflicts:
            for r, a in zip(members, annotations):
                writer.writerow([
                    sha, str(r.image), str(r.label) if r.label else '',
                    sum(r.boxes.values()), ','.join(map(str, sorted(r.classes))),
                    repr(a),
                ])
    skipped = sum(len(members) for _, members, _ in conflicts)
    report = [
        f'Original images: {source_count}',
        f'Unique clean images used: {kept_count}',
        f'Identical extra images removed (same pixels/bytes AND annotations): {identical_extra}',
        f'Conflicting identical-image groups: {len(conflicts)}',
        f'Images excluded from new training dataset due to annotation conflict: {skipped}',
        '',
        'Original Label Studio export is NOT modified.',
        'Review duplicate_conflicts.csv to inspect images that have identical contents but different YOLO boxes.',
        'All conflicting copies are omitted from this generated dataset, not arbitrarily selected or merged.',
        'If many images were excluded, fix the annotations before training seriously.',
    ]
    (dest / 'duplicates_summary.txt').write_text('\n'.join(report) + '\n', encoding='utf-8')
    return report

def split_groups(groups, n_classes: int, seed: int):
    rng = random.Random(seed)
    rng.shuffle(groups)
    count = sum(g['n'] for g in groups)
    target = {'train': count - 2*round(count*.1), 'val': round(count*.1), 'test': round(count*.1)}
    assignments = {}
    filled = Counter()
    class_total = Counter()
    by_class = defaultdict(list)
    for index, g in enumerate(groups):
        for cls in g['cls']:
            class_total[cls] += 1
            by_class[cls].append(index)
    cover = {s:set() for s in ('train','val','test')}

    def assign(i, split):
        assignments[i] = split
        filled[split] += groups[i]['n']
        cover[split].update(groups[i]['cls'])

    # First, provide each observed class at least one TRAIN example.
    for cls in sorted(range(n_classes), key=lambda c: (class_total[c], c)):
        if class_total[cls] == 0 or cls in cover['train']:
            continue
        possibilities = [i for i in by_class[cls] if i not in assignments]
        if not possibilities:
            continue
        possibilities.sort(key=lambda i: (-len(groups[i]['cls'] - cover['train']), groups[i]['n']))
        assign(possibilities[0], 'train')

    # Allocate holdout examples for class coverage (when feasible).
    # At least 2 distinct images for val; at least 3 for test as a heuristic.
    for split, min_total in [('val', 2), ('test', 3)]:
        for cls in sorted(range(n_classes), key=lambda c: (class_total[c], c)):
            if class_total[cls] < min_total or cls in cover[split]:
                continue
            possibilities = [i for i in by_class[cls] if i not in assignments]
            if not possibilities:
                continue
            if filled[split] >= target[split]:
                continue
            possibilities.sort(key=lambda i: (-len(groups[i]['cls']-cover[split]), groups[i]['n']))
            assign(possibilities[0], split)

    # Fill split sizes with leftovers, then put remaining samples into train.
    remaining = [i for i in range(len(groups)) if i not in assignments]
    rng.shuffle(remaining)
    for i in remaining:
        options = [s for s in ('val','test') if filled[s] < target[s]]
        if options:
            split = max(options, key=lambda s: target[s] - filled[s])
        else:
            split = 'train'
        assign(i, split)
    return assignments, class_total, target


def write_dataset(dest:Path, groups, assignments, names, missing, targets):
    for split in ('train','val','test'):
        (dest/split/'images').mkdir(parents=True, exist_ok=False)
        (dest/split/'labels').mkdir(parents=True, exist_ok=False)
    box_stats = {s:Counter() for s in ('train','val','test')}
    img_stats = {s:Counter() for s in ('train','val','test')}
    image_totals = Counter()
    for group_index, grp in enumerate(groups):
        split = assignments[group_index]
        for rec in grp['members']:
            # Add a stable prefix so same-stem files cannot overwrite one another.
            rel_hash = hashlib.sha1(rec.rel.as_posix().encode('utf-8')).hexdigest()[:12]
            stem = rec.image.stem[:90]
            new_stem = rel_hash+'_'+stem
            outimg = dest/split/'images'/(new_stem+rec.image.suffix.lower())
            outtxt = dest/split/'labels'/(new_stem+'.txt')
            shutil.copy2(rec.image, outimg)
            if rec.label:
                shutil.copy2(rec.label, outtxt)
            else:
                outtxt.write_text('', encoding='utf-8')
            image_totals[split] += 1
            img_stats[split].update(rec.classes)
            box_stats[split].update(rec.boxes)

    config = {
        'path': dest.as_posix(),
        'train':'train/images',
        'val':'val/images',
        'test':'test/images',
        'nc':len(names),
        'names':{i:v for i,v in enumerate(names)},
    }
    (dest/'data.yaml').write_text(yaml.safe_dump(config,sort_keys=False,allow_unicode=True), encoding='utf-8')
    csvpath = dest/'class_distribution.csv'
    with csvpath.open('w',newline='',encoding='utf-8-sig') as f:
        wr = csv.writer(f)
        wr.writerow(['class_id','class_name','train_images','train_boxes','val_images','val_boxes','test_images','test_boxes'])
        for i, name in enumerate(names):
            wr.writerow([i,name,*[v for s in ('train','val','test') for v in (img_stats[s][i],box_stats[s][i])]])

    nonempty = sum(box_stats['train'].values())
    missing_train = [names[i] for i in range(len(names)) if box_stats['train'][i] == 0]
    missing_val = [names[i] for i in range(len(names)) if box_stats['val'][i] == 0]
    under_train = [names[i] for i in range(len(names)) if 0 < box_stats['train'][i] < 10]
    report = [
        f'TONG SO CLASS: {len(names)}', f'Anh khong tim thay file label .txt: {missing} (co the la anh nen)',
        f'Split muc tieu: {targets}',
        *[f'{s.upper()}: {image_totals[s]} images, {sum(box_stats[s].values())} boxes' for s in ('train','val','test')],
        f'Class co 0 box Train: {len(missing_train)}',
        *['  - '+s for s in missing_train],
        f'Class co 0 box Validation: {len(missing_val)}',
        *['  - '+s for s in missing_val],
        f'Class co 1-9 box Train: {len(under_train)}',
        *['  - '+s for s in under_train],
        'CANH BAO: thieu class trong val/test khong the duoc giai quyet neu so anh cua class qua it.',
        'CANH BAO: anh giong gan nhau (khong trung byte) can duoc kiem tra thu cong de tranh data leakage.',
    ]
    (dest/'split_report.txt').write_text('\n'.join(report)+'\n',encoding='utf-8')
    print('\n'.join(report[:7]))
    print(f'CSV: {csvpath}\nReport: {dest / "split_report.txt"}\nYAML: {dest / "data.yaml"}')


def main():
    parser = argparse.ArgumentParser(description='Chia dataset YOLO with Images cua Label Studio cho YOLO11')
    parser.add_argument('source',type=Path,help='Thu muc giai nen export Label Studio')
    parser.add_argument('output',type=Path,help='Thu muc moi de luu ket qua')
    parser.add_argument('--seed',type=int,default=42)
    args=parser.parse_args()
    src=find_source(args.source.expanduser().resolve())
    dest=args.output.expanduser().resolve()
    if dest.exists():
        raise FileExistsError(f'Da ton tai thu muc dich: {dest}. Chon ten khac de khong ghi de.')
    if src==dest or src in dest.parents and dest == src:
        raise ValueError('Khong duoc dung chung thu muc nguon va dich')
    names=read_classes(src/'classes.txt')
    recs,missing=collect(src,len(names))
    print(f'Tim thay {len(recs)} anh, {len(names)} class, {missing} anh thieu file labels (co the la anh nen).')
    groups, conflicts, identical_extra = group_samples(recs)
    if not groups:
        raise ValueError('Tat ca anh deu co nhan mau thuan. Khong co du lieu sach de chia.')
    print(f'Anh trung nhan giong nhau (loai ban sao du): {identical_extra}')
    print(f'Nhom anh trung nhung nhan mau thuan: {len(conflicts)}')
    print(f'So anh nhan mau thuan tam loai khoi tap train: {sum(len(x[1]) for x in conflicts)}')
    assignments,counts,targets=split_groups(groups,len(names),args.seed)
    dest.mkdir(parents=True,exist_ok=False)
    write_dataset(dest,groups,assignments,names,missing,targets)
    summary = write_duplicate_report(dest, conflicts, identical_extra, len(recs), len(groups))
    print('\n' + '\n'.join(summary))
    print(f'Xem chi tiet nhan mau thuan: {dest / "duplicate_conflicts.csv"}')

if __name__=='__main__':
    main()
