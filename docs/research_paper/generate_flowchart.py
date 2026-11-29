import matplotlib.pyplot as plt
import matplotlib.patches as patches

# Create figure for Flowchart (Fig 2)
fig, ax = plt.subplots(figsize=(7, 9.5), dpi=300)
ax.set_xlim(0, 10)
ax.set_ylim(0, 14)
ax.axis('off')

# Style constants
box_face = '#F4F7FB'
box_edge = '#1E3A8A'
text_color = '#0F172A'
arrow_color = '#1E3A8A'

def draw_box(y, text, h=1.0, w=7.6, x=1.2, fill=box_face, edge=box_edge, lw=1.8, style='round,pad=0.3', fontsize=10, bold=False):
    rect = patches.FancyBboxPatch((x, y), w, h, boxstyle=style, facecolor=fill, edgecolor=edge, linewidth=lw)
    ax.add_patch(rect)
    weight = 'bold' if bold else 'normal'
    ax.text(x + w/2, y + h/2, text, ha='center', va='center', fontsize=fontsize, color=text_color, weight=weight, multialignment='center')

def draw_arrow(x, y1, y2, label=None, label_side='right'):
    ax.annotate('', xy=(x, y2), xytext=(x, y1),
                arrowprops=dict(facecolor=arrow_color, edgecolor=arrow_color, width=1.5, headwidth=7, headlength=7))
    if label:
        offset = 0.2 if label_side == 'right' else -0.2
        ha = 'left' if label_side == 'right' else 'right'
        ax.text(x + offset, (y1 + y2)/2, label, fontsize=9, color='#1E3A8A', weight='bold', ha=ha, va='center')

# 1. Entrance Scan
draw_box(12.5, "Scan RFID Card / Entry QR at Entrance Kiosk", h=0.8, bold=True)
draw_arrow(5.0, 12.5, 11.8)

# 2. Account & Cart
draw_box(11.0, "Verify Account Status & Balance Limit;\nInitialize Active Virtual Cart; Open Entrance Barrier", h=0.8)
draw_arrow(5.0, 11.0, 10.3)

# 3. Shelf Interaction (Decision/Action)
draw_box(9.2, "Customer Interacts with Shelf Compartment:\nItem Removal or Replacement Detected", h=0.8, fill='#E0F2FE', edge='#0284C7', bold=True)
draw_arrow(5.0, 9.2, 8.4)

# 4. Multi-modal Sensing (Parallel boxes)
draw_box(7.2, "Load Cell (HX711):\nMeasures Weight Differential Δm;\nCheck |Δm - n·m_i| ≤ ε", h=1.0, w=3.6, x=1.1, fontsize=8.5)
draw_box(7.2, "Overhead Vision (YOLO11n):\nEvent-triggered Visual Inference;\nDetects Hand Pose & Picked SKU", h=1.0, w=3.6, x=5.3, fontsize=8.5)

# Arrows from 3 to parallel boxes
ax.annotate('', xy=(2.9, 8.2), xytext=(4.0, 8.4), arrowprops=dict(facecolor=arrow_color, edgecolor=arrow_color, width=1.2, headwidth=6))
ax.annotate('', xy=(7.1, 8.2), xytext=(6.0, 8.4), arrowprops=dict(facecolor=arrow_color, edgecolor=arrow_color, width=1.2, headwidth=6))

# Arrows from parallel boxes to fusion
ax.annotate('', xy=(4.5, 6.4), xytext=(2.9, 7.2), arrowprops=dict(facecolor=arrow_color, edgecolor=arrow_color, width=1.2, headwidth=6))
ax.annotate('', xy=(5.5, 6.4), xytext=(7.1, 7.2), arrowprops=dict(facecolor=arrow_color, edgecolor=arrow_color, width=1.2, headwidth=6))

# 5. Fusion Engine
draw_box(5.4, "Sensor Fusion Engine:\nCross-check Weight Delta Δm with YOLO11n Visual SKU", h=0.8, fill='#FEF3C7', edge='#D97706', bold=True)
draw_arrow(5.0, 5.4, 4.6)

# 6. Agreement Branch
draw_box(3.7, "Consistent?\n(Weight & Vision Match)", h=0.7, w=3.4, x=3.3, style='round,pad=0.2', fontsize=9.5, bold=True)

# Branch Yes -> Update cart
draw_arrow(5.0, 3.7, 2.9, label="Yes")
draw_box(2.0, "Update Real-Time Virtual Cart\n(Broadcast via WebSockets to User / Dashboard)", h=0.8)

# Branch No -> Ambiguous Flag
ax.annotate('', xy=(8.5, 2.8), xytext=(6.7, 4.05),
            arrowprops=dict(facecolor='#DC2626', edgecolor='#DC2626', width=1.2, headwidth=6))
ax.text(7.7, 3.7, "No", fontsize=9, color='#DC2626', weight='bold')
draw_box(2.0, "Flag as AMBIGUOUS_ACTION\n(Staff Review / Discrepancy Queue)", h=0.8, w=3.2, x=6.6, fill='#FEE2E2', edge='#DC2626', fontsize=8.5)

# Connect to exit
ax.annotate('', xy=(5.0, 1.4), xytext=(5.0, 2.0), arrowprops=dict(facecolor=arrow_color, edgecolor=arrow_color, width=1.2, headwidth=6))

# 7. Exit & Payment
draw_box(0.5, "Customer Proceeds to Exit Kiosk:\nFinalize Bill -> Scan Dynamic VietQR -> Webhook Settlement -> Unlock Exit Gate", h=0.8, fill='#ECFDF5', edge='#059669', bold=True)

# Loop back from cart update to shelf interaction
ax.annotate('', xy=(1.0, 9.6), xytext=(1.0, 2.4),
            arrowprops=dict(arrowstyle='->', color='#64748B', lw=1.5, connectionstyle='arc3,rad=-0.2'))
ax.text(0.3, 6.0, "Customer continues\nshopping (Loop)", rotation=90, ha='center', va='center', fontsize=8.5, color='#64748B')

plt.tight_layout()
output_path = r"C:\Users\thang\Desktop\tap-take-go\revised_flowchart.png"
plt.savefig(output_path, dpi=300, bbox_inches='tight')
print(f"Flowchart saved to {output_path}")
