/**
 * TCFD rig map layers: the department's map layers (hydrants, stations, districts…) on the rig map. The department keeps
 * them switched off everywhere else, so the rig map does not follow those switches: every layer shows unless the crew
 * turned it off with the LAYERS button on the rig map, which is remembered on this tablet.
 *
 * They always sit under the route, the rig and the call. Areas are borders with a faint fill, hydrants wait until the
 * map is close enough to read them, and names show for everything else once close.
 */
import { useCustomMapsStore } from '@resgrid/data';
import { type DepartmentMapLayer, useDepartmentLayers } from '@resgrid/features/map';
import { useTranslation } from '@resgrid/i18n';
import { CircleLayer, FillLayer, LineLayer, MapLayersSheet, OfflineDepartmentLayers, ShapeSource, SymbolLayer, useMapCapabilities } from '@resgrid/maps';
import { Layers } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useRigModeStore } from './rig-mode-store';

const FALLBACK_COLOR = '#e2e8f0';
const HYDRANT_MIN_ZOOM = 12.5;
const NAME_MIN_ZOOM = 11.5;
const RETRY_MS = 60 * 1000;

// A colour the map cannot read would break the layer: only plain hex (what Resgrid sends) is used.
const toHexColor = (value: unknown): string | null => (typeof value === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim()) ? value.trim() : null);

const isHydrantLayer = (name: string): boolean => /hydrant/i.test(name);

export interface RigMapLayers {
  enabled: boolean;
  layers: DepartmentMapLayer[];
  toggle: (layerId: string) => void;
}

/** The department layers with the rig map's own on/off choice; fetches the shapes of the ones that are on. */
export function useRigMapLayers(): RigMapLayers {
  const { layers: enabled } = useMapCapabilities();
  const { layers: departmentLayers } = useDepartmentLayers(enabled);
  const layerGeoJSON = useCustomMapsStore((state) => state.layerGeoJSON);
  const layersOff = useRigModeStore((state) => state.layersOff);

  const layers = useMemo(() => departmentLayers.map((layer) => ({ ...layer, isOn: !layersOff.includes(layer.id) })), [departmentLayers, layersOff]);

  // The shapes are not kept over a restart; without signal, ask again every minute until they arrive.
  const missing = layers
    .filter((layer) => layer.isOn && layerGeoJSON[layer.id] === undefined)
    .map((layer) => layer.id)
    .join('|');

  useEffect(() => {
    if (!missing) return undefined;
    const fetchMissing = () => {
      for (const layerId of missing.split('|')) void useCustomMapsStore.getState().fetchLayerGeoJSON(layerId);
    };
    fetchMissing();
    const timer = setInterval(fetchMissing, RETRY_MS);

    return () => clearInterval(timer);
  }, [missing]);

  const toggle = useCallback((layerId: string) => useRigModeStore.getState().toggleLayer(layerId), []);

  return { enabled, layers, toggle };
}

const RigMapLayer: React.FC<{ layer: DepartmentMapLayer }> = ({ layer }) => {
  const fallback = toHexColor(layer.color) ?? FALLBACK_COLOR;
  const shape = useMemo<GeoJSON.FeatureCollection | null>(
    () =>
      layer.data
        ? {
            type: 'FeatureCollection',
            features: layer.data.features.map((feature) => {
              const name: unknown = feature.properties?.name ?? feature.properties?.Name;

              return { type: 'Feature', geometry: feature.geometry, properties: { rigColor: toHexColor(feature.properties?.color) ?? fallback, rigName: typeof name === 'string' ? name : '' } };
            }),
          }
        : null,
    [layer.data, fallback]
  );

  if (!shape || shape.features.length === 0) return null;
  const id = `tcfd-rig-layer-${layer.id}`;
  const hydrants = isHydrantLayer(layer.name);

  // `belowLabels`: under everything the rig map draws itself, also when the shapes arrive after it.
  return (
    <ShapeSource id={id} shape={shape}>
      <FillLayer id={`${id}-fill`} belowLabels filter={['==', ['geometry-type'], 'Polygon']} style={{ fillColor: ['get', 'rigColor'], fillOpacity: 0.05 }} />
      <LineLayer id={`${id}-line`} belowLabels filter={['!=', ['geometry-type'], 'Point']} style={{ lineColor: ['get', 'rigColor'], lineWidth: 2, lineOpacity: 0.8 }} />
      <CircleLayer
        id={`${id}-points`}
        belowLabels
        minZoomLevel={hydrants ? HYDRANT_MIN_ZOOM : undefined}
        filter={['==', ['geometry-type'], 'Point']}
        style={{ circleRadius: hydrants ? 4.5 : 7, circleColor: ['get', 'rigColor'], circleStrokeColor: '#0b1220', circleStrokeWidth: 1.5 }}
      />
      {hydrants ? null : (
        <SymbolLayer
          id={`${id}-names`}
          belowLabels
          minZoomLevel={NAME_MIN_ZOOM}
          filter={['==', ['geometry-type'], 'Point']}
          style={{ textField: ['get', 'rigName'], textSize: 12, textOffset: [0, 1.2], textAnchor: 'top', textColor: '#ffffff', textHaloColor: '#0b1220', textHaloWidth: 1.5 }}
        />
      )}
    </ShapeSource>
  );
};

/** The layers themselves, inside the rig `MapView`. */
export const RigMapLayerShapes: React.FC<{ rigLayers: RigMapLayers }> = ({ rigLayers }) => {
  const { enabled, layers } = rigLayers;
  const onIds = useMemo(() => (layers.length > 0 ? layers.filter((layer) => layer.isOn).map((layer) => layer.id) : null), [layers]);
  const drawnIds = useMemo(() => layers.filter((layer) => layer.isOn && layer.data).map((layer) => layer.id), [layers]);

  if (!enabled) return null;

  return (
    <>
      {layers.map((layer) => (layer.isOn && layer.data ? <RigMapLayer key={layer.id} layer={layer} /> : null))}
      <OfflineDepartmentLayers visibleLayerIds={onIds} excludeLayerIds={drawnIds} showLabels={false} idPrefix="tcfd-rig-offline-layers" />
    </>
  );
};

/** The LAYERS button in the map's corner and its list of layers, beside the `MapView`. */
export const RigMapLayersButton: React.FC<{ rigLayers: RigMapLayers }> = ({ rigLayers }) => {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const { enabled, layers, toggle } = rigLayers;
  const items = useMemo(() => layers.map((layer) => ({ Id: layer.id, Name: layer.name, Color: layer.color || null })), [layers]);
  const toggles = useMemo(() => Object.fromEntries(layers.map((layer) => [layer.id, layer.isOn])), [layers]);

  if (!enabled || layers.length === 0) return null;

  return (
    <>
      <Pressable style={styles.button} onPress={() => setIsOpen(true)} accessibilityRole="button" testID="tcfd-rig-map-layers">
        <View>
          <Layers size={22} color="#ffffff" />
        </View>
        <Text style={styles.buttonText}>{t('tcfd_rig.layers')}</Text>
      </Pressable>
      <MapLayersSheet isOpen={isOpen} onClose={() => setIsOpen(false)} layers={items} toggles={toggles} onToggle={toggle} />
    </>
  );
};

const styles = StyleSheet.create({
  button: { flexDirection: 'row', alignItems: 'center', height: 52, paddingHorizontal: 16, borderRadius: 12, backgroundColor: '#1e3a8a' },
  buttonText: { color: '#ffffff', fontSize: 17, fontWeight: '800', marginLeft: 8 },
});
