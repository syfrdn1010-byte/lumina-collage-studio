import React, { useEffect, useRef, useState } from 'react';
import { Crop, Trash2, Upload } from 'lucide-react';
import { CollageDocument, CollageLayer, SlotLayer } from '../types/collage';
import { renderCollageToCanvas } from '../engine/canvasRenderer';

interface CanvasStageProps {
  doc: CollageDocument;
  selectedLayerId: string | null;
  zoom: number;
  showPrintGuides: boolean;
  cropModeSlotId: string | null;
  onSelectLayer: (id: string | null) => void;
  onSetCropMode: (slotId: string | null) => void;
  onUpdateLayerGeometry: (
    layerId: string,
    patch: Partial<Pick<CollageLayer, 'x' | 'y' | 'width' | 'height' | 'rotation'>>,
    commitHistory?: boolean,
  ) => void;
  onUpdatePhotoTransform: (
    slotId: string,
    patch: { offsetX?: number; offsetY?: number; scale?: number },
    commitHistory?: boolean,
  ) => void;
  onDropAssetOnSlot: (slotId: string, assetId: string) => void;
  onDropFilesOnSlot: (slotId: string, files: FileList) => void;
  onDeleteLayer: (layerId: string) => void;
  onTriggerSlotPhotoUpload: (slotId: string) => void;
  onContainerMeasured: (width: number, height: number) => void;
}

type ResizeHandleDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface DragSession {
  mode: 'move' | 'resize' | 'pan-photo';
  layerId: string;
  handle?: ResizeHandleDir;
  startClientX: number;
  startClientY: number;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
  origPhotoOffsetX: number;
  origPhotoOffsetY: number;
}

export const CanvasStage: React.FC<CanvasStageProps> = ({
  doc,
  selectedLayerId,
  zoom,
  showPrintGuides,
  cropModeSlotId,
  onSelectLayer,
  onSetCropMode,
  onUpdateLayerGeometry,
  onUpdatePhotoTransform,
  onDropAssetOnSlot,
  onDropFilesOnSlot,
  onDeleteLayer,
  onTriggerSlotPhotoUpload,
  onContainerMeasured,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [dragOverSlotId, setDragOverSlotId] = useState<string | null>(null);
  const [snapGuide, setSnapGuide] = useState<{ x: number | null; y: number | null }>({ x: null, y: null });
  const dragRef = useRef<DragSession | null>(null);

  // Measure viewport to compute ideal fit-to-screen zoom
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        onContainerMeasured(entry.contentRect.width, entry.contentRect.height);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [onContainerMeasured]);

  // Render collage composition onto high-DPI canvas whenever doc changes
  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Render at crisp screen resolution capped at 1800px for smooth 60fps interaction
    const previewScale = Math.min(1, 1800 / Math.max(doc.width, doc.height));
    const timer = window.requestAnimationFrame(() => {
      if (cancelled) return;
      void renderCollageToCanvas(canvas, doc, {
        scale: previewScale,
        maxPhotoProcessDim: 1100,
        drawPlaceholders: true,
      });
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(timer);
    };
  }, [doc]);

  // Pointer drag / resize / crop-pan handler
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const session = dragRef.current;
      if (!session) return;

      const dxDoc = (e.clientX - session.startClientX) / zoom;
      const dyDoc = (e.clientY - session.startClientY) / zoom;

      if (session.mode === 'pan-photo') {
        const nextOffsetX = Math.max(-100, Math.min(100, session.origPhotoOffsetX + (dxDoc / session.origW) * 100));
        const nextOffsetY = Math.max(-100, Math.min(100, session.origPhotoOffsetY + (dyDoc / session.origH) * 100));
        onUpdatePhotoTransform(
          session.layerId,
          { offsetX: Math.round(nextOffsetX * 10) / 10, offsetY: Math.round(nextOffsetY * 10) / 10 },
          false,
        );
        return;
      }

      if (session.mode === 'move') {
        let nx = Math.round(session.origX + dxDoc);
        let ny = Math.round(session.origY + dyDoc);

        // Magnetic snapping to canvas center
        const snapThreshold = 14 / zoom;
        const centerX = doc.width / 2;
        const centerY = doc.height / 2;
        let guideX: number | null = null;
        let guideY: number | null = null;

        if (Math.abs(nx + session.origW / 2 - centerX) < snapThreshold) {
          nx = Math.round(centerX - session.origW / 2);
          guideX = centerX;
        }
        if (Math.abs(ny + session.origH / 2 - centerY) < snapThreshold) {
          ny = Math.round(centerY - session.origH / 2);
          guideY = centerY;
        }

        setSnapGuide({ x: guideX, y: guideY });
        onUpdateLayerGeometry(session.layerId, { x: nx, y: ny }, false);
        return;
      }

      if (session.mode === 'resize' && session.handle) {
        const minSize = 36;
        let nx = session.origX;
        let ny = session.origY;
        let nw = session.origW;
        let nh = session.origH;

        if (session.handle.includes('e')) {
          nw = Math.max(minSize, Math.round(session.origW + dxDoc));
        }
        if (session.handle.includes('s')) {
          nh = Math.max(minSize, Math.round(session.origH + dyDoc));
        }
        if (session.handle.includes('w')) {
          const proposedW = Math.max(minSize, Math.round(session.origW - dxDoc));
          nx = Math.round(session.origX + (session.origW - proposedW));
          nw = proposedW;
        }
        if (session.handle.includes('n')) {
          const proposedH = Math.max(minSize, Math.round(session.origH - dyDoc));
          ny = Math.round(session.origY + (session.origH - proposedH));
          nh = proposedH;
        }

        onUpdateLayerGeometry(session.layerId, { x: nx, y: ny, width: nw, height: nh }, false);
      }
    };

    const onPointerUp = () => {
      const session = dragRef.current;
      if (!session) return;
      dragRef.current = null;
      setSnapGuide({ x: null, y: null });

      if (session.mode === 'pan-photo') {
        onUpdatePhotoTransform(session.layerId, {}, true);
      } else {
        onUpdateLayerGeometry(session.layerId, {}, true);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [doc.width, doc.height, zoom, onUpdateLayerGeometry, onUpdatePhotoTransform]);

  const startDrag = (e: React.PointerEvent, layer: CollageLayer, mode: DragSession['mode'], handle?: ResizeHandleDir) => {
    if (layer.locked) return;
    e.stopPropagation();
    onSelectLayer(layer.id);

    const slot = layer.type === 'slot' ? layer : null;
    dragRef.current = {
      mode,
      layerId: layer.id,
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: layer.x,
      origY: layer.y,
      origW: layer.width,
      origH: layer.height,
      origPhotoOffsetX: slot?.photo?.transform.offsetX ?? 0,
      origPhotoOffsetY: slot?.photo?.transform.offsetY ?? 0,
    };
  };

  const displayW = Math.round(doc.width * zoom);
  const displayH = Math.round(doc.height * zoom);
  const bleedDisplayPx = showPrintGuides && doc.bleedMm > 0 ? ((doc.bleedMm / 25.4) * doc.dpi) * zoom : 0;

  const physWidthMm = ((doc.width / Math.max(72, doc.dpi)) * 25.4).toFixed(1);
  const physHeightMm = ((doc.height / Math.max(72, doc.dpi)) * 25.4).toFixed(1);
  const slotCount = doc.layers.filter((l) => l.type === 'slot').length;
  const filledSlots = doc.layers.filter((l) => l.type === 'slot' && l.photo).length;

  return (
    <main className="canvas-stage-wrap">
      <div
        ref={viewportRef}
        className="canvas-viewport"
        onMouseDown={(e) => {
          if (e.target === viewportRef.current) {
            onSelectLayer(null);
            onSetCropMode(null);
          }
        }}
      >
        <div
          className="canvas-artboard-container"
          style={{ width: displayW, height: displayH }}
          onWheel={(e) => {
            if (!cropModeSlotId) return;
            const slot = doc.layers.find((l) => l.id === cropModeSlotId && l.type === 'slot') as SlotLayer | undefined;
            if (!slot?.photo) return;
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.08 : -0.08;
            const nextScale = Math.max(0.3, Math.min(4, Number((slot.photo.transform.scale + delta).toFixed(2))));
            onUpdatePhotoTransform(slot.id, { scale: nextScale }, false);
          }}
        >
          <canvas ref={canvasRef} id="collage-main-canvas" />

          {/* Interactive Layer Hitboxes & Handles */}
          <div className="selection-overlay">
            {doc.layers.map((layer) => {
              if (!layer.visible) return null;
              const isSelected = layer.id === selectedLayerId;
              const isCrop = layer.id === cropModeSlotId && layer.type === 'slot' && Boolean(layer.photo);
              const isDragOver = layer.id === dragOverSlotId;

              return (
                <div
                  key={layer.id}
                  data-layer-id={layer.id}
                  className={`layer-hitbox ${isSelected ? 'selected' : ''} ${isCrop ? 'crop-mode' : ''} ${
                    isDragOver ? 'drag-over' : ''
                  }`}
                  style={{
                    left: layer.x * zoom,
                    top: layer.y * zoom,
                    width: layer.width * zoom,
                    height: layer.height * zoom,
                    transform: layer.rotation ? `rotate(${layer.rotation}deg)` : undefined,
                    zIndex: isSelected ? 20 : layer.type === 'slot' ? 5 : 4,
                  }}
                  onPointerDown={(e) => startDrag(e, layer, isCrop ? 'pan-photo' : 'move')}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    if (layer.type === 'slot') {
                      if (layer.photo) {
                        onSetCropMode(isCrop ? null : layer.id);
                      } else {
                        onTriggerSlotPhotoUpload(layer.id);
                      }
                    }
                  }}
                  onDragOver={(e) => {
                    if (layer.type !== 'slot') return;
                    e.preventDefault();
                    setDragOverSlotId(layer.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverSlotId === layer.id) setDragOverSlotId(null);
                  }}
                  onDrop={(e) => {
                    if (layer.type !== 'slot') return;
                    e.preventDefault();
                    e.stopPropagation();
                    setDragOverSlotId(null);
                    const assetId = e.dataTransfer.getData('text/lumina-asset-id');
                    if (assetId) {
                      onDropAssetOnSlot(layer.id, assetId);
                    } else if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                      onDropFilesOnSlot(layer.id, e.dataTransfer.files);
                    }
                  }}
                >
                  {isSelected && !layer.locked && (
                    <>
                      {/* Floating context pill above selected layer */}
                      <div className="floating-slot-bar" onPointerDown={(e) => e.stopPropagation()}>
                        {layer.type === 'slot' && (
                          <>
                            <button
                              onClick={() => onTriggerSlotPhotoUpload(layer.id)}
                              title="Pilih / Ganti Foto di Slot Ini"
                            >
                              <Upload size={11} />
                              <span>{layer.photo ? 'Ganti Foto' : 'Pilih Foto'}</span>
                            </button>
                            {layer.photo && (
                              <button
                                className={isCrop ? 'active' : ''}
                                onClick={() => onSetCropMode(isCrop ? null : layer.id)}
                                title="Geser & Zoom Foto di Dalam Bingkai (atau klik ganda slot)"
                              >
                                <Crop size={11} />
                                <span>{isCrop ? 'Selesai Geser' : 'Atur Crop'}</span>
                              </button>
                            )}
                          </>
                        )}
                        <button
                          onClick={() => onDeleteLayer(layer.id)}
                          title="Hapus Layer"
                          style={{ color: '#ff6961' }}
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>

                      {!isCrop && (
                        <>
                          {(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as ResizeHandleDir[]).map((dir) => (
                            <div
                              key={dir}
                              className={`resize-handle ${dir}`}
                              onPointerDown={(e) => startDrag(e, layer, 'resize', dir)}
                            />
                          ))}
                        </>
                      )}
                    </>
                  )}
                </div>
              );
            })}

            {/* Magnetic Center Snap Guides */}
            {snapGuide.x !== null && (
              <div
                style={{
                  position: 'absolute',
                  left: snapGuide.x * zoom,
                  top: 0,
                  bottom: 0,
                  width: 1,
                  background: '#0A84FF',
                  pointerEvents: 'none',
                  zIndex: 30,
                }}
              />
            )}
            {snapGuide.y !== null && (
              <div
                style={{
                  position: 'absolute',
                  top: snapGuide.y * zoom,
                  left: 0,
                  right: 0,
                  height: 1,
                  background: '#0A84FF',
                  pointerEvents: 'none',
                  zIndex: 30,
                }}
              />
            )}

            {/* Print Bleed Safe Margin & Corner Trim Indicators */}
            {showPrintGuides && bleedDisplayPx > 0 && (
              <div
                style={{
                  position: 'absolute',
                  inset: bleedDisplayPx,
                  border: '1px dashed rgba(229, 169, 60, 0.85)',
                  pointerEvents: 'none',
                  zIndex: 28,
                }}
              >
                <span
                  style={{
                    position: 'absolute',
                    top: 4,
                    left: 6,
                    fontSize: 9.5,
                    fontWeight: 600,
                    background: 'rgba(20,20,24,0.8)',
                    color: '#E5A93C',
                    padding: '1px 5px',
                    borderRadius: 3,
                  }}
                >
                  Safe Trim ({doc.bleedMm} mm bleed)
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Studio Status Bar */}
      <footer className="canvas-statusbar">
        <div className="status-pills">
          <span>
            <strong>{doc.name}</strong>
          </span>
          <span>
            {doc.width} × {doc.height} px
          </span>
          <span>
            {physWidthMm} × {physHeightMm} mm @ {doc.dpi} DPI
          </span>
          <span>
            Slot: {filledSlots}/{slotCount} terisi
          </span>
        </div>
        <div className="status-pills">
          {cropModeSlotId ? (
            <span style={{ color: 'var(--amber)' }}>
              Mode Crop Aktif — Seret untuk menggeser foto, Scroll untuk zoom, Klik ganda untuk keluar
            </span>
          ) : (
            <span>Klik ganda slot berisi foto untuk mengatur posisi crop • Tarik foto langsung ke slot</span>
          )}
        </div>
      </footer>
    </main>
  );
};
