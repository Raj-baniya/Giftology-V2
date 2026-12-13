import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { BottomSheet, Button, Input, Skeleton } from '@/design-system';
import { useAuth, useToast } from '@/app/providers';
import {
  fetchPlayComments,
  postPlayComment,
  type PlayVideoItem,
} from '@/services/playService';

export interface PlayCommentsSheetProps {
  video: PlayVideoItem | null;
  onClose: () => void;
}

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(1, Math.floor(diffMs / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function PlayCommentsSheet({ video, onClose }: PlayCommentsSheetProps) {
  const { user, fullName } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [commentText, setCommentText] = useState('');

  const videoId = video?.id ?? '';

  const { data: comments = [], isLoading } = useQuery({
    queryKey: ['play-comments', videoId],
    queryFn: () => fetchPlayComments(videoId),
    enabled: Boolean(video),
  });

  const postMutation = useMutation({
    mutationFn: () => {
      if (!user || !video) {
        throw new Error('Sign in to post a comment');
      }
      return postPlayComment(video.id, user.id, commentText, fullName);
    },
    onSuccess: (created) => {
      setCommentText('');
      queryClient.setQueryData(
        ['play-comments', videoId],
        (prev: typeof comments | undefined) => [created, ...(prev ?? [])],
      );
      showToast({ title: 'Comment posted', variant: 'success' });
    },
    onError: (err: Error) => {
      showToast({
        title: 'Could not post comment',
        description: err.message,
        variant: 'error',
      });
    },
  });

  return (
    <BottomSheet
      isOpen={Boolean(video)}
      onClose={onClose}
      title={video ? `Comments · ${video.title}` : 'Comments'}
      footer={
        user ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              postMutation.mutate();
            }}
            className="flex items-center gap-2"
          >
            <div className="flex-1">
              <Input
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Share what you love about this gift..."
                maxLength={500}
                required
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              isLoading={postMutation.isPending}
              aria-label="Post comment"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
            </Button>
          </form>
        ) : (
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-muted">Sign in to join the conversation.</p>
            <Link to="/account" onClick={onClose}>
              <Button variant="primary" size="sm">
                Sign In
              </Button>
            </Link>
          </div>
        )
      }
    >
      {isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : comments.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted">
          No comments yet — be the first to share your thoughts!
        </p>
      ) : (
        <ul className="space-y-3">
          {comments.map((comment) => (
            <li
              key={comment.id}
              className="rounded-sm border border-hairline bg-canvas p-3 space-y-1"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-ink">{comment.author_name}</span>
                <span className="text-muted">
                  {formatRelativeTime(comment.created_at)}
                </span>
              </div>
              <p className="text-sm text-ink leading-relaxed">{comment.body}</p>
            </li>
          ))}
        </ul>
      )}
    </BottomSheet>
  );
}
