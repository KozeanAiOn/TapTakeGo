from pathlib import Path
from collections import Counter
import yaml

root = Path(r"C:\yolo_shelf\dataset_vnproducts")
data = yaml.safe_load(
    (root / "data.yaml").read_text(encoding="utf-8")
)

names = data["names"]
if isinstance(names, list):
    names = dict(enumerate(names))
else:
    names = {int(k): v for k, v in names.items()}

for split in ["train", "valid"]:
    counts = Counter()

    for file in (root / split / "labels").glob("*.txt"):
        for line in file.read_text().splitlines():
            parts = line.split()
            if len(parts) == 5:
                counts[int(parts[0])] += 1

    print(f"\n{split.upper()}")
    print("Total objects:", sum(counts.values()))

for i, name in sorted(names.items()):
    print(f"{i}: {name}: {counts[i]} objects")
