import React, { useState, useCallback } from 'react';
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ChevronDown, ChevronUp, GripVertical, User, Info, Shuffle } from 'lucide-react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { shuffleDistinct } from '@/lib/rotation-shuffle';
import { rotationMemberLabel } from '@/lib/rotation-member-label';
import { buttonClass } from '@/components/njangi';
import { organizerRowLabel, organizerTagShown } from '@/lib/member-list-label';
import { moveByOne } from '@/lib/rotation-move';

interface Member {
  address: string;
  joinDate?: number;
  status: 'active' | 'suspended' | 'exited';
  position?: number;
  depositPaid?: boolean;
}

interface SortableMemberProps {
  member: Member;
  id: string;
  index: number;
  shortenAddress: (address: string) => string;
  memberNames?: Record<string, string>;
  isAdmin: boolean;
  viewerIsOrganizer: boolean;
  viewerName?: string | null;
  /** How many rows the list has, so the last row's "down" is off. */
  count: number;
  /** Moves this row one place: -1 up (paid sooner), 1 down. */
  onMove: (index: number, direction: -1 | 1) => void;
}

interface RotationOrderListProps {
  members: Member[];
  adminAddress: string;
  currentUserAddress: string;
  shortenAddress: (address: string) => string;
  /**
   * Names members gave in their join requests, keyed by lowercase address
   * (the page's memberNameMap, as the approvals list shows them). A member
   * missing from it is shown by address alone.
   */
  memberNames?: Record<string, string>;
  /**
   * The signed-in person's own name, from their sign-in. Used only for the
   * organizer's row when the organizer is the one looking (the organizer
   * files no join request, so `memberNames` never names them).
   */
  currentUserName?: string | null;
  onSaveOrder: (newOrder: string[]) => void;
  onCancelEdit: () => void;
}

// Sortable member component
const SortableMember: React.FC<SortableMemberProps> = ({ 
  member, 
  id,
  index, 
  shortenAddress,
  memberNames,
  isAdmin,
  viewerIsOrganizer,
  viewerName,
  count,
  onMove,
}) => {
  const label = organizerRowLabel(
    rotationMemberLabel(member.address, memberNames, shortenAddress),
    { isOrganizer: isAdmin, viewerIsOrganizer, viewerName },
  );
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
  } = useSortable({ id });
  
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  
  return (
    <div 
      ref={setNodeRef} 
      style={style}
      className="mb-2 flex items-center rounded-2xl border border-paper-line bg-white p-3"
    >
      <div 
        className="me-2 flex h-11 w-8 cursor-move touch-none items-center justify-center" 
        {...attributes} 
        {...listeners}
      >
        <GripVertical size={20} className="text-soot-3" />
      </div>
      <div className="flex items-center flex-1 min-w-0">
        <div className="me-3 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-paper-sunk">
          <User size={16} className="text-soot-2" />
        </div>
        <div className="min-w-0">
          <div className="break-words text-base font-semibold text-soot">
            {label.primary}
            {organizerTagShown(isAdmin, label) && (
              <span className="ms-2 rounded-full bg-paper-sunk px-2 py-0.5 text-sm font-semibold text-soot">
                Organizer
              </span>
            )}
          </div>
          {label.secondary && (
            <div className="font-mono text-sm text-soot-3">{label.secondary}</div>
          )}
          <div className="text-[15px] text-soot-2">
            Position {index + 1}
          </div>
        </div>
      </div>
      {/* Up and down, for a phone: dragging was the only way to reorder. */}
      <div className="ms-2 flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => onMove(index, -1)}
          disabled={index === 0}
          aria-label={`Move ${label.primary} up to position ${index}`}
          className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-slate-300 text-soot hover:bg-paper-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronUp size={18} />
        </button>
        <button
          type="button"
          onClick={() => onMove(index, 1)}
          disabled={index === count - 1}
          aria-label={`Move ${label.primary} down to position ${index + 2}`}
          className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-slate-300 text-soot hover:bg-paper-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronDown size={18} />
        </button>
      </div>
    </div>
  );
};

const RotationOrderList: React.FC<RotationOrderListProps> = ({
  members,
  adminAddress,
  currentUserAddress,
  shortenAddress,
  memberNames,
  currentUserName,
  onSaveOrder,
  onCancelEdit,
}) => {
  // Convert members to a sorted array that we can reorder
  const [memberList, setMemberList] = useState<Member[]>([...members]);
  const isCurrentUserAdmin = currentUserAddress === adminAddress;
  
  // Create a list of sortable items with unique IDs
  const items = memberList.map(member => member.address);
  
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );
  
  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event;
    
    if (active.id !== over?.id && over) {
      setMemberList((items) => {
        const oldIndex = items.findIndex(item => item.address === active.id);
        const newIndex = items.findIndex(item => item.address === over.id);
        
        return arrayMove(items, oldIndex, newIndex);
      });
    }
  }, []);
  
  /**
   * Stages a random order in the list, the same way dragging does. The user
   * still presses Save.
   *
   * This used to live on the parent page and commit straight to the save
   * confirmation, leaving this list untouched — so it looked like nothing had
   * happened, and pressing it again just queued another confirmation for a
   * different order.
   */
  const handleMove = useCallback((index: number, direction: -1 | 1) => {
    setMemberList((current) => moveByOne(current, index, direction));
  }, []);

  const handleShuffle = useCallback(() => {
    setMemberList((current) => shuffleDistinct(current, (member) => member.address));
  }, []);

  const handleSave = () => {
    // Extract the addresses in the new order
    const newOrderAddresses = memberList.map(member => member.address);
    onSaveOrder(newOrderAddresses);
  };
  
  return (
    <div className="mb-4">
      <h3 className="mb-2 text-[21px] font-semibold leading-tight tracking-tight text-soot">Manage Rotation Order</h3>
      <div className="mb-4 flex items-center text-base leading-relaxed text-soot-2">
        <p>
          Drag members, or use the up and down arrows, to set the order in which they
          will receive payouts. Position 1 will receive the first payout, position 2 the
          second, and so on.
        </p>
        <Tooltip.Provider>
          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <button className="ms-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-soot-2 hover:bg-paper-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold">
                <Info size={16} />
              </button>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content
                className="max-w-xs rounded-xl bg-night px-3 py-2 text-sm text-mist shadow-lg"
                sideOffset={5}
              >
                <p className="font-medium">The organizer can take any turn</p>
                <p className="mt-1">Put the organizer anywhere in the payout order, like any other member.</p>
                <Tooltip.Arrow className="fill-night" />
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>
        </Tooltip.Provider>
      </div>
      {isCurrentUserAdmin && (
        <div className="mb-4 rounded-2xl bg-paper-sunk px-4 py-3 text-base leading-relaxed text-soot-2">
          Rotation order is managed here only. Deposit returns and member removals are handled in the Members table.
        </div>
      )}
      
      <DndContext 
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext 
          items={items}
          strategy={verticalListSortingStrategy}
        >
          <div className="space-y-2 my-4">
            {memberList.map((member, index) => (
              <SortableMember
                key={member.address}
                id={member.address}
                member={member}
                index={index}
                shortenAddress={shortenAddress}
                memberNames={memberNames}
                isAdmin={member.address === adminAddress}
                viewerIsOrganizer={isCurrentUserAdmin}
                viewerName={currentUserName}
                count={memberList.length}
                onMove={handleMove}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
      
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <button
          onClick={handleShuffle}
          disabled={memberList.length < 2}
          className={buttonClass({ tone: 'quiet', size: 'sm' })}
        >
          <Shuffle size={16} />
          Shuffle
        </button>
        <div className="flex gap-3">
        <button
          onClick={onCancelEdit}
          className={buttonClass({ tone: 'quiet', size: 'sm' })}
        >
          Cancel
        </button>
        <button
          onClick={handleSave}
          className={buttonClass({ tone: 'ink', size: 'sm' })}
        >
          Save Rotation Order
        </button>
        </div>
      </div>
    </div>
  );
};

export default RotationOrderList; 
