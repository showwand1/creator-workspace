import ContentDetails from '@/components/ContentDetails'

export default function ContentVideoPage({ params }: { params: { videoId: string } }) {
  return <ContentDetails videoId={params.videoId} />
}
