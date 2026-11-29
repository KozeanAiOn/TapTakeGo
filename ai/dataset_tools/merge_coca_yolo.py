"""
Ghep 4 anh Coca Zero (YOLO Label Studio) vao dataset YOLO 150 class.
KHONG xoa/sua dataset goc. Chi luu du lieu moi vao --out.

Vi du tren Windows:
  python merge_coca_yolo.py --base "C:\\yolo_shelf\\dataset_vnproducts_ready_v2" --coca "C:\\yolo_shelf\\coca_zero_reviewed.zip" --out "C:\\yolo_shelf\\dataset_vnproducts_v3" --repeat 8

Cac anh Coca moi chi duoc them vao TRAIN. Can anh moi doc lap cho Validation/Test.
"""
import argparse
import shutil
import zipfile
import io
from pathlib import Path

try:
    import yaml
except ImportError:
    raise SystemExit("Thieu PyYAML. Chay trong .venv cua YOLO: python -m pip install pyyaml")

EXTS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
NEW_NAMES = ("coca_zero_vani", "coca_zero_nangcap")


def get_old_classes(path):
    data = yaml.safe_load(path.read_text(encoding="utf-8-sig"))
    ns = data.get("names")
    if isinstance(ns, list):
        names = list(map(str, ns))
    elif isinstance(ns, dict):
        norm = {int(k): str(v) for k, v in ns.items()}
        if set(norm) != set(range(len(norm))):
            raise ValueError("ID trong names cua data.yaml cu khong lien tuc tu 0")
        names = [norm[i] for i in range(len(norm))]
    else:
        raise ValueError("data.yaml cu khong co 'names' hop le")
    if len(names) != 150:
        raise ValueError(f"Can dataset goc 150 classes, nhung YAML co {len(names)}")
    if any(n in names for n in NEW_NAMES):
        raise ValueError("Class Coca moi da ton tai trong names cu; dung ghep trung")
    return names


def read_coca(z):
    fs = [n for n in z.namelist() if not n.endswith("/")]
    image_files = sorted(n for n in fs if n.startswith("images/") and Path(n).suffix.lower() in EXTS)
    if not image_files:
        raise ValueError("ZIP khong co images/*.jpg (hoac *.png)")
    class_files = [n for n in fs if n.endswith("classes.txt")]
    if len(class_files) != 1:
        raise ValueError("ZIP can dung 1 classes.txt")
    input_names = [x.strip() for x in z.read(class_files[0]).decode("utf-8-sig").splitlines() if x.strip()]
    if input_names not in [list(NEW_NAMES), ["coca_zero", "coca_zero_nangcap"]]:
        raise ValueError(f"classes.txt bat ngo: {input_names!r}. Can xac nhan lai thu tu")
    records = []
    for img in image_files:
        stem = Path(img).stem
        lab = f"labels/{stem}.txt"
        if lab not in fs:
            raise ValueError(f"Thieu nhan: {lab}")
        valid_lines=[]
        for k, raw in enumerate(z.read(lab).decode("utf-8-sig").splitlines(), 1):
            raw=raw.strip()
            if not raw: continue
            a=raw.split()
            if len(a) != 5:
                raise ValueError(f"{lab} dong {k}: phai co 5 so (class xc yc w h)")
            cat=int(a[0]); xywh=list(map(float,a[1:]))
            if cat not in (0,1):
                raise ValueError(f"{lab} dong {k}: class {cat} khong thuoc 0,1")
            x,y,w,h=xywh
            if not (0 <= x <= 1 and 0 <= y <= 1 and 0 < w <= 1 and 0 < h <= 1 and
                    x-w/2 >= -1e-6 and y-h/2 >= -1e-6 and x+w/2 <= 1.000001 and y+h/2 <= 1.000001):
                raise ValueError(f"{lab} dong {k}: toa do bounding box khong hop le")
            if w*h < 0.0005:
                raise ValueError(f"{lab} dong {k}: phat hien box qua nho, co the danh nham. Hay dung ZIP reviewed.")
            valid_lines.append(f"{150+cat} " + " ".join(a[1:]))
        if not valid_lines:
            raise ValueError(f"Anh {img} khong co box nao")
        records.append((img, z.read(img), valid_lines))
    return records


def main():
    ap = argparse.ArgumentParser(description="Merge Coca YOLO 2 new classes into existing 150-class YOLO dataset")
    ap.add_argument("--base", default=r"C:\yolo_shelf\dataset_vnproducts_ready_v2", help="Thu muc dataset goc 150 class")
    ap.add_argument("--coca", default=r"C:\yolo_shelf\coca_zero_reviewed.zip", help="File ZIP Coca da sua nhan")
    ap.add_argument("--out", default=r"C:\yolo_shelf\dataset_vnproducts_v3", help="Thu muc moi (chua ton tai)")
    ap.add_argument("--repeat", type=int, default=8, help="So lan lay mau moi anh Coca trong TRAIN (mac dinh 8)")
    args=ap.parse_args()
    base, source, output = Path(args.base).resolve(), Path(args.coca).resolve(), Path(args.out).resolve()
    if not (1 <= args.repeat <= 30): raise ValueError("--repeat can tu 1 den 30")
    if output == base or base in output.parents or output in base.parents:
        raise ValueError("Thu muc output khong duoc trung/nam trong/bao quanh dataset goc")
    if output.exists():
        raise FileExistsError(f"Da ton tai: {output}. Khong ghi de; doi --out thanh thu muc moi.")
    if not source.exists(): raise FileNotFoundError(f"Khong tim thay file ZIP: {source}")
    for s in ("train", "val", "test"):
        for folder in ("images","labels"):
            if not (base / s / folder).is_dir():
                raise FileNotFoundError(f"Khong tim thay {base/s/folder}")
    classes = get_old_classes(base / "data.yaml")
    with zipfile.ZipFile(source) as z:
        new_records = read_coca(z)
    print(f"OK: {len(new_records)} anh Coca, ", sum(len(x[2]) for x in new_records), "boxes. Remap 0->150, 1->151")
    stage=output.parent / (output.name + ".incomplete")
    if stage.exists():
        raise FileExistsError(f"Da co thu muc tam {stage}. Hay kiem tra va xoa neu do lan chay loi truoc.")
    try:
        stage.mkdir(parents=True)
        for s in ("train","val","test"):
            shutil.copytree(base/s, stage/s)
        count=0
        for img, b, labels in new_records:
            stem=Path(img).stem
            suffix=Path(img).suffix.lower()
            for repeat_index in range(args.repeat):
                name=f"coca_add_{stem}_r{repeat_index+1:02d}"
                (stage / "train" / "images" / (name + suffix)).write_bytes(b)
                (stage / "train" / "labels" / (name + ".txt")).write_text("\n".join(labels)+"\n",encoding="utf-8")
                count+=1
        # De lam ro: repeat tao ban sao nham tang tan suat hoc, KHONG tang do da dang anh.
        meta={
            "path": output.as_posix(),
            "train":"train/images",
            "val":"val/images",
            "test":"test/images",
            "nc":len(classes)+2,
            "names":{i:name for i,name in enumerate(classes+list(NEW_NAMES))}
        }
        (stage/"data.yaml").write_text(yaml.safe_dump(meta,allow_unicode=True,sort_keys=False),encoding="utf-8")
        report=(
            f"Original classes: {len(classes)}\n"
            f"Added class 150: {NEW_NAMES[0]}\n"
            f"Added class 151: {NEW_NAMES[1]}\n"
            f"Original Coca images: {len(new_records)}\n"
            f"Original Coca boxes: {sum(len(x[2]) for x in new_records)}\n"
            f"Copies per Coca image in TRAIN: {args.repeat}\n"
            f"Total Coca image files added to TRAIN: {count}\n"
            f"NEW CLASSES IN VAL/TEST: NONE (new independent evaluation photos required).\n"
            f"Old train/val/test kept unchanged; original dataset not modified.\n"
            f"Duplicate copies are for sampling only; they are NOT independent new data.\n"
        )
        (stage/"merge_report.txt").write_text(report,encoding="utf-8")
        stage.rename(output)
        print(report)
        print("HOAN TAT ->",output)
    except Exception:
        print("Co loi, du lieu goc van nguyen. Thu muc tam (neu co):",stage)
        raise

if __name__ == "__main__":
    main()
