import React from 'react';
import ElectronNavigation from '../../../../desktop/navigation/ElectronNavigation';
import WebNavigation from '../../../../web/WebNavigation';
import MobileNavigation from '../../../../mobile/navigation/MobileNavigation';

interface NavigationProps {
  fileButtons?: any[];
  toolButtons?: any[];
  hideFileButtons?: boolean;
  headerControl?: React.ReactNode;
}

const Navigation: React.FC<NavigationProps> = ({ fileButtons = [], toolButtons = [], hideFileButtons = false, headerControl }) => {
    
  const isDesktop = (import.meta as any).env?.VITE_DIST === 'desktop';
  const isMobile = (import.meta as any).env?.VITE_DIST === 'mobile';

  if (isDesktop) {
    return <ElectronNavigation fileButtons={fileButtons} toolButtons={toolButtons} headerControl={headerControl} hideFileButtons={hideFileButtons} />;
  }
  if (isMobile) {
    return <MobileNavigation fileButtons={hideFileButtons ? [] : fileButtons} toolButtons={toolButtons} headerControl={headerControl} />;
  }
  return <WebNavigation fileButtons={hideFileButtons ? [] : fileButtons} toolButtons={toolButtons} headerControl={headerControl} />;
};

export default Navigation;
