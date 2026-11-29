import { StyleSheet } from 'react-native'

export const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#0b1220' },
  root: { flex: 1, backgroundColor: '#0b1220' },
  webView: { flex: 1, backgroundColor: '#0b1220' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0b1220', padding: 24 },
  mark: { width: 96, height: 96, marginBottom: 20 },
  title: { color: '#f3f6fb', fontSize: 20, fontWeight: '700', textAlign: 'center' },
  message: { color: '#9ca8b8', fontSize: 14, lineHeight: 21, marginTop: 12, textAlign: 'center' },
  action: { backgroundColor: '#2fe0c2', borderRadius: 10, marginTop: 24, minWidth: 140, paddingHorizontal: 22, paddingVertical: 13 },
  actionText: { color: '#04221d', fontSize: 15, fontWeight: '700', textAlign: 'center' },
  banner: { position: 'absolute', left: 12, right: 12, backgroundColor: '#2a1d08', borderColor: '#f0b44c', borderRadius: 12, borderWidth: 1, padding: 14 },
  bannerText: { color: '#f6e7c8', fontSize: 14, lineHeight: 20 },
  bannerActions: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 10, gap: 10 },
  bannerButton: { backgroundColor: '#f0b44c', borderRadius: 8, paddingHorizontal: 16, paddingVertical: 8 },
})
