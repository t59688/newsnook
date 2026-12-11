package com.aizeek.newsnook;

import android.graphics.Rect;
import android.view.ActionMode;
import android.view.Menu;
import android.view.MenuItem;
import android.view.View;

/** Decorates Chromium's selection toolbar; the WebView retains its selection, handles and Copy. */
final class BrowserLinkSelection extends ActionMode.Callback2 {
    private static final int LINK_ACTIONS = View.generateViewId();
    private final ActionMode.Callback delegate;
    private final Runnable nativeSelectionStarted;
    private final Runnable showActions;

    BrowserLinkSelection(ActionMode.Callback delegate, Runnable nativeSelectionStarted, Runnable showActions) {
        this.nativeSelectionStarted = nativeSelectionStarted;
        this.delegate = delegate;
        this.showActions = showActions;
    }

    private boolean addLinkActions(Menu menu) {
        if (menu.findItem(LINK_ACTIONS) != null) return false;
        menu.add(Menu.NONE, LINK_ACTIONS, Menu.CATEGORY_SECONDARY, "链接操作")
            .setShowAsAction(MenuItem.SHOW_AS_ACTION_NEVER);
        return true;
    }

    @Override public boolean onCreateActionMode(ActionMode mode, Menu menu) {
        if (!delegate.onCreateActionMode(mode, menu)) return false;
        nativeSelectionStarted.run();
        addLinkActions(menu);
        return true;
    }

    @Override public boolean onPrepareActionMode(ActionMode mode, Menu menu) {
        boolean changed = delegate.onPrepareActionMode(mode, menu);
        return addLinkActions(menu) || changed;
    }

    @Override public boolean onActionItemClicked(ActionMode mode, MenuItem item) {
        if (item.getItemId() != LINK_ACTIONS) return delegate.onActionItemClicked(mode, item);
        mode.finish();
        showActions.run();
        return true;
    }

    @Override public void onDestroyActionMode(ActionMode mode) { delegate.onDestroyActionMode(mode); }

    @Override public void onGetContentRect(ActionMode mode, View view, Rect outRect) {
        if (delegate instanceof ActionMode.Callback2)
            ((ActionMode.Callback2)delegate).onGetContentRect(mode, view, outRect);
        else super.onGetContentRect(mode, view, outRect);
    }
}
